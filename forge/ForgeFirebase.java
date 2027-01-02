// Loaded only for whole-app builds with Firebase Performance enabled.
// The app's SDK supplies the actual timing and collection policy.
import java.util.function.UnaryOperator;
import org.objectweb.asm.Attribute;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;

public final class ForgeFirebase implements UnaryOperator<byte[]> {
    private static final String CLIENT = "com/google/firebase/perf/network/FirebasePerfOkHttpClient";

    // Mirror the plugin's exclusions, especially the wrapper's own calls.
    private static boolean excluded(String name) {
        return name.startsWith("android/") || name.startsWith("firebase/perf/") ||
            name.startsWith("com/google/firebase/") || name.startsWith("com/google/protobuf/") ||
            name.startsWith("com/google/android/apps/common/proguard/") ||
            name.startsWith("com/google/android/datatransport/") || name.startsWith("com/google/android/gms/") ||
            name.startsWith("com/google/common") || name.startsWith("okhttp3/") || name.startsWith("okio/") ||
            name.regionMatches(true, 0, "META-INF/", 0, 9);
    }

    // Most classes don't even mention Call. Check for its CONSTANT_Utf8
    // before allocating a visitor or parsing method bodies.
    private static boolean candidate(byte[] bytes) {
        String name = "okhttp3/Call";
        outer: for (int i = 3; i <= bytes.length - name.length(); i++) {
            if (bytes[i] != 'o' || bytes[i - 1] != name.length() || bytes[i - 2] != 0 || bytes[i - 3] != 1) continue;
            for (int j = 1; j < name.length(); j++) if (bytes[i + j] != name.charAt(j)) continue outer;
            return true;
        }
        return false;
    }

    @Override public byte[] apply(byte[] bytes) {
        if (!candidate(bytes)) return bytes;
        ClassReader reader = new ClassReader(bytes);
        if (excluded(reader.getClassName())) return bytes;
        ClassWriter writer = new ClassWriter(reader, 0);
        Calls calls = new Calls(writer);
        reader.accept(calls, 0);
        return calls.changed ? writer.toByteArray() : bytes;
    }

    private static final class Calls extends ClassVisitor {
        boolean instrumented, changed;
        Calls(ClassWriter writer) { super(Opcodes.ASM9, writer); }

        @Override public void visitAttribute(Attribute attribute) {
            if (attribute.type.equals("PerfInstrumentedAttribute")) instrumented = true;
            super.visitAttribute(attribute);
        }

        @Override public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
            MethodVisitor method = super.visitMethod(access, name, desc, signature, exceptions);
            if (instrumented) return method;
            return new MethodVisitor(api, method) {
                @Override public void visitMethodInsn(int opcode, String owner, String name, String desc, boolean itf) {
                    // The receiver becomes the first argument. The stack and frames stay the same.
                    if (opcode == Opcodes.INVOKEINTERFACE && owner.equals("okhttp3/Call") &&
                        ((name.equals("execute") && desc.equals("()Lokhttp3/Response;")) ||
                         (name.equals("enqueue") && desc.equals("(Lokhttp3/Callback;)V")))) {
                        super.visitMethodInsn(Opcodes.INVOKESTATIC, CLIENT, name, "(Lokhttp3/Call;" + desc.substring(1), false);
                        changed = true;
                    } else {
                        super.visitMethodInsn(opcode, owner, name, desc, itf);
                    }
                }
            };
        }
    }
}
