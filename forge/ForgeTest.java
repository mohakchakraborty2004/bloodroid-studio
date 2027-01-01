// Runs the local tests of one module in its own short-lived JVM and appends
// one JSON line per event to a file. `ForgeTest REQUEST` reads key=value
// lines: out, classes, class, method. The engines are compiled against the
// project's own JUnit, so they live in two other classes.
// See docs/tests.md.
import java.io.ByteArrayOutputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Stream;

public final class ForgeTest {
    private static OutputStream events;
    private static int passed, failed, skipped;
    // Output of a test that prints without end must not fill the disk.
    private static long budget = 4 << 20;
    static final Set<String> classes = new LinkedHashSet<>(), methods = new LinkedHashSet<>();

    public static void main(String[] args) throws Exception {
        Path root = null;
        for (String line : Files.readAllLines(Path.of(args[0]))) {
            int at = line.indexOf('=');
            String value = line.substring(at + 1);
            switch (line.substring(0, at)) {
                case "out" -> events = new FileOutputStream(value, true);
                case "classes" -> root = Path.of(value);
                case "class" -> classes.add(value);
                case "method" -> methods.add(value);
                default -> { }
            }
        }
        System.setOut(new PrintStream(new Tap(System.out), true, StandardCharsets.UTF_8));
        System.setErr(new PrintStream(new Tap(System.err), true, StandardCharsets.UTF_8));
        int code = 1;
        try {
            List<String> names = names(root);
            String engine = present("org.junit.platform.launcher.Launcher") ? "ForgeTestPlatform" : present("org.junit.runner.JUnitCore") ? "ForgeTestJUnit4" : null;
            if (engine == null) throw new IllegalStateException("No JUnit on the test classpath. Add testImplementation(\"junit:junit:4.13.2\") or a JUnit 5 engine.");
            Class.forName(engine).getMethod("run", List.class).invoke(null, names);
            if (passed + failed + skipped == 0) event("log", "text", "No tests matched.");
            code = failed == 0 ? 0 : 1;
        } catch (Throwable error) {
            Throwable cause = error instanceof java.lang.reflect.InvocationTargetException && error.getCause() != null ? error.getCause() : error;
            event("error", "text", trace(cause));
        }
        System.out.flush();
        System.err.flush();
        event("done", "passed", "" + passed, "failed", "" + failed, "skipped", "" + skipped);
        // A test can leave threads behind. The run ends with the tests.
        Runtime.getRuntime().halt(code);
    }

    static boolean present(String name) {
        try { Class.forName(name, false, ForgeTest.class.getClassLoader()); return true; }
        catch (ClassNotFoundException | LinkageError absent) { return false; }
    }

    // Every top-level or nested class that was compiled from the test sources.
    private static List<String> names(Path root) throws IOException {
        Set<String> wanted = new LinkedHashSet<>(classes);
        for (String method : methods) wanted.add(method.substring(0, method.indexOf('#')));
        if (!wanted.isEmpty()) return new ArrayList<>(wanted);
        List<String> found = new ArrayList<>();
        try (Stream<Path> files = Files.walk(root)) {
            files.filter(f -> f.toString().endsWith(".class")).sorted().forEach(f -> {
                String name = root.relativize(f).toString();
                name = name.substring(0, name.length() - 6).replace('/', '.');
                if (!name.endsWith("module-info") && !name.matches(".*\\$\\d.*")) found.add(name);
            });
        }
        return found;
    }

    // `name` of a parameterized test carries "[0]" after the method name.
    static boolean wanted(String type, String name) {
        if (methods.isEmpty() || classes.contains(type)) return true;
        int at = name == null ? -1 : name.indexOf('[');
        return methods.contains(type + "#" + name) || (at > 0 && methods.contains(type + "#" + name.substring(0, at)));
    }

    static void started(String type, String name) { event("start", "class", type, "name", name); }

    static void ended(String type, String name, String status, long ms, Throwable error, String reason) {
        System.out.flush();
        System.err.flush();
        if (status.equals("passed")) passed++; else if (status.equals("failed")) failed++; else skipped++;
        event("end", "class", type, "name", name, "status", status, "ms", "" + ms,
            "message", error != null ? String.valueOf(error) : reason == null ? "" : reason, "trace", error == null ? "" : trace(error));
    }

    static String trace(Throwable error) {
        StringWriter text = new StringWriter();
        error.printStackTrace(new PrintWriter(text));
        String full = text.toString();
        return full.length() > 16384 ? full.substring(0, 16384) + "\n…" : full;
    }

    static synchronized void event(String type, String... fields) {
        StringBuilder out = new StringBuilder("{\"t\":\"").append(type).append('"');
        for (int i = 0; i < fields.length; i += 2) {
            out.append(",\"").append(fields[i]).append("\":");
            quote(out, fields[i + 1] == null ? "" : fields[i + 1]);
        }
        try { events.write(out.append("}\n").toString().getBytes(StandardCharsets.UTF_8)); }
        catch (IOException full) { Runtime.getRuntime().halt(3); }
    }

    private static void quote(StringBuilder out, String text) {
        out.append('"');
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c == '\n') out.append("\\n");
            else if (c < 32 || c == 127 || Character.isSurrogate(c)) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        out.append('"');
    }

    private static final class Tap extends OutputStream {
        private final OutputStream under;
        private final ByteArrayOutputStream line = new ByteArrayOutputStream();
        Tap(OutputStream under) { this.under = under; }
        @Override public synchronized void write(int b) {
            line.write(b);
            if (b == '\n' || line.size() > 8192) flushLine();
        }
        @Override public synchronized void flush() { if (line.size() > 0) flushLine(); }
        private void flushLine() {
            if (budget > 0) {
                budget -= line.size();
                event("out", "text", budget > 0 ? line.toString(StandardCharsets.UTF_8) : "… further test output is left out\n");
            }
            line.reset();
        }
    }
}
