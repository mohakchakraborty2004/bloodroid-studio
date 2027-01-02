// Runs separately from the signer. Only the verified Tink runtime and the
// resolver's AppDependencies protobuf are needed. No project code or keys.
import com.google.crypto.tink.BinaryKeysetReader;
import com.google.crypto.tink.HybridEncrypt;
import com.google.crypto.tink.KeysetHandle;
import com.google.crypto.tink.hybrid.HybridConfig;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.zip.DeflaterOutputStream;

public final class ForgeSdk {
    // Public encryption recipient from Android's SdkDependencyDataGeneratorTask,
    // identical in AGP 9.0.1, 9.3.2 and 9.5.3. This is not an APK signing key.
    private static final String RECIPIENT = "CKy/wZcKEtsBCs4BCj10eXBlLmdvb2dsZWFwaXMuY29tL2dvb2dsZS5jcnlwdG8udGluay5FY2llc0FlYWRIa2RmUHVibGljS2V5EooBEkQKBAgCEAMSOhI4CjB0eXBlLmdvb2dsZWFwaXMuY29tL2dvb2dsZS5jcnlwdG8udGluay5BZXNHY21LZXkSAhAQGAEYAxogwkR7ElbV+XpJ7hOA5u0kbPpRDeF1G4Ktco0IIxX5TtkiIDMwe2OsoX4KurYv8eR8rRdO/TulJpmmRUPk7KGmrY3MGAMQARisv8GXCiAE";

    public static void main(String[] args) throws Exception {
        HybridConfig.register();
        var recipient = KeysetHandle.readNoSecret(BinaryKeysetReader.withBytes(Base64.getDecoder().decode(RECIPIENT)));
        var data = new ByteArrayOutputStream();
        try (var compressed = new DeflaterOutputStream(data)) {
            compressed.write(Base64.getDecoder().decode(System.in.readAllBytes()));
        }
        var encrypted = recipient.getPrimitive(HybridEncrypt.class).encrypt(data.toByteArray(),
            "SDK_DEPENDENCY_INFO".getBytes(StandardCharsets.UTF_8));
        Files.write(Path.of("sdk.pb"), encrypted);
    }
}
