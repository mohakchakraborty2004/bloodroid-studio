// The release step that writes an Android App Bundle: lays the parts of the
// build out as the base module, lets bundletool build the bundle and signs
// it as a JAR. Runs once in a JVM of its own. Arguments are key=value lines
// on standard input, so that no password is on a command line or on disk.
import com.android.tools.build.bundletool.commands.BuildBundleCommand;
import com.google.common.collect.ImmutableList;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.CertificateFactory;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;
import jdk.security.jarsigner.JarSigner;

public final class ForgeBundle {
    private static List<String> args;

    private static List<String> all(String key) {
        List<String> found = new ArrayList<>();
        for (String arg : args) if (arg.startsWith(key + "=")) found.add(arg.substring(key.length() + 1));
        return found;
    }

    private static String or(String key, String fallback) {
        List<String> found = all(key);
        return found.isEmpty() ? fallback : found.get(0);
    }

    private static String one(String key) {
        String value = or(key, null);
        if (value == null) throw new IllegalArgumentException("Missing " + key);
        return value;
    }

    private static final Set<String> SEEN = new HashSet<>();

    // Copies the files of one archive into the module, renamed by `prefix`.
    private static void copy(String archive, ZipOutputStream out, java.util.function.Function<String, String> rename) throws IOException {
        try (ZipFile zip = new ZipFile(archive)) {
            for (ZipEntry entry : java.util.Collections.list(zip.entries())) {
                if (entry.isDirectory()) continue;
                String name = rename.apply(entry.getName());
                if (name == null || !SEEN.add(name)) continue;
                out.putNextEntry(new ZipEntry(name));
                try (InputStream in = zip.getInputStream(entry)) { in.transferTo(out); }
                out.closeEntry();
            }
        }
    }

    private static void module(Path module) throws IOException {
        try (ZipOutputStream out = new ZipOutputStream(Files.newOutputStream(module))) {
            // bundletool compresses the bundle itself. This copy is read once.
            out.setLevel(Deflater.BEST_SPEED);
            copy(one("res"), out, name -> name.equals("AndroidManifest.xml") ? "manifest/AndroidManifest.xml" : name);
            int next = 1;
            for (String dex : all("dex")) {
                try (ZipFile zip = new ZipFile(dex)) {
                    for (ZipEntry entry : java.util.Collections.list(zip.entries())) {
                        out.putNextEntry(new ZipEntry("dex/classes" + (next == 1 ? "" : next) + ".dex"));
                        try (InputStream in = zip.getInputStream(entry)) { in.transferTo(out); }
                        out.closeEntry();
                        next++;
                    }
                }
            }
            for (String lib : all("lib")) copy(lib, out, name -> name);
            for (String assets : all("assets")) copy(assets, out, name -> name);
            for (String root : all("root")) copy(root, out, name -> "root/" + name);
        }
    }

    private static String quoted(String text) { return "\"" + text.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }

    // What the Android plugin keeps uncompressed, plus what the app names.
    private static String config() {
        StringBuilder globs = new StringBuilder();
        for (String end : (".3g2 .3gp .3gpp .3gpp2 .aac .amr .awb .gif .imy .jet .jpeg .jpg .m4a .m4v .mid .midi .mkv .mp2 .mp3 .mp4 " +
            ".mpeg .mpg .ogg .opus .png .rtttl .smf .tflite .wav .webm .webp .wma .wmv .xmf " + String.join(" ", all("nocompress"))).trim().split(" ")) {
            StringBuilder glob = new StringBuilder("**");
            for (char c : end.toCharArray()) {
                if (Character.isLetter(c)) glob.append('[').append(Character.toLowerCase(c)).append(Character.toUpperCase(c)).append(']');
                else glob.append(c);
            }
            if (globs.length() > 0) globs.append(',');
            globs.append(quoted(glob.toString()));
        }
        StringBuilder splits = new StringBuilder();
        for (String dimension : all("nosplit")) {
            if (splits.length() > 0) splits.append(',');
            splits.append("{\"value\":").append(quoted(dimension)).append(",\"negate\":true}");
        }
        return "{\"optimizations\":{\"splitsConfig\":{" + (splits.length() == 0 ? "" : "\"splitDimension\":[" + splits + "]") + "}," +
            "\"uncompressNativeLibraries\":{\"enabled\":true,\"alignment\":\"PAGE_ALIGNMENT_16K\"},\"storeArchive\":{\"enabled\":true}}," +
            "\"compression\":{\"uncompressedGlob\":[" + globs + "]}}";
    }

    private static void sign(Path in, Path out) throws Exception {
        char[] pass = one("pass").toCharArray();
        KeyStore keys = KeyStore.getInstance(new File(one("ks")), pass);
        String alias = one("alias");
        PrivateKey key = (PrivateKey) keys.getKey(alias, or("keypass", one("pass")).toCharArray());
        var chain = keys.getCertificateChain(alias);
        if (key == null || chain == null) throw new IllegalStateException("No key " + alias + " in the keystore");
        JarSigner signer = new JarSigner.Builder(key, CertificateFactory.getInstance("X.509").generateCertPath(Arrays.asList(chain)))
            .digestAlgorithm("SHA-256").signerName("CERT").build();
        try (ZipFile zip = new ZipFile(in.toFile()); OutputStream stream = Files.newOutputStream(out)) { signer.sign(zip, stream); }
        // Read back: every entry has to carry the signature that was made.
        try (var jar = new java.util.jar.JarFile(out.toFile(), true)) {
            for (var entry : java.util.Collections.list(jar.entries())) {
                if (entry.isDirectory() || entry.getName().startsWith("META-INF/")) continue;
                try (InputStream data = jar.getInputStream(entry)) { data.transferTo(OutputStream.nullOutputStream()); }
                var signers = entry.getCodeSigners();
                if (signers == null || !signers[0].getSignerCertPath().getCertificates().get(0).equals(chain[0])) {
                    throw new IllegalStateException("The signature of " + entry.getName() + " does not verify");
                }
            }
        }
    }

    public static void main(String[] argv) throws Exception {
        try (BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) { args = in.lines().toList(); }
        try {
            Path work = Path.of(one("work"));
            Path module = work.resolve("base.zip");
            module(module);
            Path config = work.resolve("BundleConfig.json");
            Files.writeString(config, config());
            Path plain = work.resolve("unsigned.aab");
            var command = BuildBundleCommand.builder().setModulesPaths(ImmutableList.of(module)).setBundleConfig(config).setOutputPath(plain);
            if (or("mapping", null) != null) command.addMetadataFile("com.android.tools.build.obfuscation", "proguard.map", Path.of(one("mapping")));
            if (or("r8metadata", null) != null) command.addMetadataFile("com.android.tools", "r8.json", Path.of(one("r8metadata")));
            if (or("appmetadata", null) != null) {
                command.addMetadataFile("com.android.tools.build.gradle", "app-metadata.properties", Path.of(one("appmetadata")));
            }
            if (or("dependencies", null) != null) {
                Path report = work.resolve("dependencies.pb");
                Files.write(report, java.util.Base64.getDecoder().decode(one("dependencies")));
                command.addMetadataFile("com.android.tools.build.libraries", "dependencies.pb", report);
            }
            for (String profile : all("profile")) {
                Path dir = Files.createDirectories(work.resolve("profiles"));
                try (ZipFile zip = new ZipFile(profile)) {
                    for (ZipEntry entry : java.util.Collections.list(zip.entries())) {
                        Path file = dir.resolve(Path.of(entry.getName()).getFileName().toString());
                        try (InputStream data = zip.getInputStream(entry)) { Files.copy(data, file); }
                        command.addMetadataFile("com.android.tools.build.profiles", file.getFileName().toString(), file);
                    }
                }
            }
            command.build().execute();
            Files.delete(module);
            if (or("ks", null) == null) Files.move(plain, Path.of(one("out")));
            else { sign(plain, Path.of(one("out"))); Files.delete(plain); }
        } catch (OutOfMemoryError e) {
            System.err.println("bundletool ran out of memory. Close other programs and build again.");
            System.exit(3);
        } catch (Exception e) {
            System.err.println(e.getMessage() == null ? e.toString() : e.getMessage());
            System.exit(1);
        }
    }
}
