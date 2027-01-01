// The android.jar local tests run against: no method body, nothing final.
// A call throws "Method x in y not mocked." or, when the project asks for
// returnDefaultValues, answers 0, false or null. Gradle makes the same JAR.
// Uses the class reader and writer inside the JDK.
import java.io.BufferedOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Enumeration;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;
import jdk.internal.org.objectweb.asm.ClassReader;
import jdk.internal.org.objectweb.asm.ClassVisitor;
import jdk.internal.org.objectweb.asm.ClassWriter;
import jdk.internal.org.objectweb.asm.MethodVisitor;
import jdk.internal.org.objectweb.asm.Opcodes;
import jdk.internal.org.objectweb.asm.Type;

public final class ForgeMockable implements Opcodes {
    // ForgeMockable android.jar out.jar true|false
    public static void main(String[] args) throws Exception {
        boolean defaults = args[2].equals("true");
        Path part = Path.of(args[1] + ".part");
        try (ZipFile in = new ZipFile(args[0]); ZipOutputStream out = new ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(part)))) {
            out.setLevel(1);
            for (Enumeration<? extends ZipEntry> all = in.entries(); all.hasMoreElements();) {
                ZipEntry entry = all.nextElement();
                String name = entry.getName();
                // The JVM has its own java.* and never reads these.
                if (!name.endsWith(".class") || name.startsWith("java/")) continue;
                byte[] code = in.getInputStream(entry).readAllBytes();
                // A class newer than this JDK understands stays as it is.
                try { code = rewrite(code, defaults); } catch (UnsupportedOperationException | IllegalArgumentException kept) { }
                ZipEntry copy = new ZipEntry(name);
                copy.setTime(0);
                out.putNextEntry(copy);
                out.write(code);
                out.closeEntry();
            }
        }
        Files.move(part, Path.of(args[1]), java.nio.file.StandardCopyOption.ATOMIC_MOVE);
    }

    static byte[] rewrite(byte[] source, boolean defaults) {
        ClassReader reader = new ClassReader(source);
        ClassWriter writer = new ClassWriter(0);
        reader.accept(new ClassVisitor(ASM8, writer) {
            private String type;
            private boolean plain;
            @Override public void visit(int version, int access, String name, String signature, String parent, String[] interfaces) {
                type = name;
                // Enums keep working: code under test switches over them.
                plain = !"java/lang/Enum".equals(parent);
                super.visit(version, access & ~ACC_FINAL, name, signature, parent, interfaces);
            }
            @Override public void visitInnerClass(String name, String outer, String inner, int access) {
                super.visitInnerClass(name, outer, inner, access & ~ACC_FINAL);
            }
            @Override public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor out = super.visitMethod(access & ~(ACC_FINAL | ACC_NATIVE), name, descriptor, signature, exceptions);
                if ((access & ACC_ABSTRACT) != 0 || name.equals("<clinit>") || !plain) return out;
                if (!name.equals("<init>")) { body(out, access, name, descriptor); return null; }
                // A constructor keeps its call to the parent and drops what follows.
                return new MethodVisitor(ASM8, out) {
                    private boolean done;
                    @Override public void visitMethodInsn(int opcode, String owner, String method, String desc, boolean itf) {
                        if (done) return;
                        super.visitMethodInsn(opcode, owner, method, desc, itf);
                        if (opcode == INVOKESPECIAL && method.equals("<init>")) {
                            done = true;
                            if (defaults) out.visitInsn(RETURN); else fail(out, "<init>");
                        }
                    }
                    @Override public void visitInsn(int opcode) { if (!done) super.visitInsn(opcode); }
                    @Override public void visitTypeInsn(int opcode, String t) { if (!done) super.visitTypeInsn(opcode, t); }
                    @Override public void visitLdcInsn(Object value) { if (!done) super.visitLdcInsn(value); }
                    @Override public void visitVarInsn(int opcode, int index) { if (!done) super.visitVarInsn(opcode, index); }
                    @Override public void visitFieldInsn(int opcode, String o, String n, String d) { if (!done) super.visitFieldInsn(opcode, o, n, d); }
                    @Override public void visitLineNumber(int line, jdk.internal.org.objectweb.asm.Label start) { }
                    @Override public void visitLocalVariable(String n, String d, String s, jdk.internal.org.objectweb.asm.Label a, jdk.internal.org.objectweb.asm.Label b, int i) { }
                    @Override public void visitMaxs(int stack, int locals) { super.visitMaxs(Math.max(stack, 4) + 3, locals); }
                };
            }
            private void fail(MethodVisitor out, String method) {
                out.visitTypeInsn(NEW, "java/lang/RuntimeException");
                out.visitInsn(DUP);
                out.visitLdcInsn("Method " + method + " in " + type.replace('/', '.') + " not mocked. See https://developer.android.com/r/studio-ui/build/not-mocked for details.");
                out.visitMethodInsn(INVOKESPECIAL, "java/lang/RuntimeException", "<init>", "(Ljava/lang/String;)V", false);
                out.visitInsn(ATHROW);
            }
            private void body(MethodVisitor out, int access, String name, String descriptor) {
                out.visitCode();
                Type result = Type.getReturnType(descriptor);
                if (!defaults) fail(out, name);
                else if (result.getSort() == Type.VOID) out.visitInsn(RETURN);
                else {
                    out.visitInsn(switch (result.getSort()) { case Type.LONG -> LCONST_0; case Type.FLOAT -> FCONST_0; case Type.DOUBLE -> DCONST_0; case Type.ARRAY, Type.OBJECT -> ACONST_NULL; default -> ICONST_0; });
                    out.visitInsn(result.getOpcode(IRETURN));
                }
                int size = (Type.getArgumentsAndReturnSizes(descriptor) >> 2) - ((access & ACC_STATIC) != 0 ? 1 : 0);
                out.visitMaxs(3, size);
                out.visitEnd();
            }
        }, ClassReader.SKIP_FRAMES);
        return writer.toByteArray();
    }
}
