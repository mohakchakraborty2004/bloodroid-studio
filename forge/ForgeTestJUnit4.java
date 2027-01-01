// JUnit 4, and every runner built on it such as Robolectric's.
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.runner.Description;
import org.junit.runner.JUnitCore;
import org.junit.runner.Request;
import org.junit.runner.RunWith;
import org.junit.runner.manipulation.Filter;
import org.junit.runner.notification.Failure;
import org.junit.runner.notification.RunListener;

public final class ForgeTestJUnit4 {
    public static void run(List<String> names) {
        List<Class<?>> found = new ArrayList<>();
        for (String name : names) {
            try {
                Class<?> type = Class.forName(name, false, ForgeTestJUnit4.class.getClassLoader());
                if (test(type)) found.add(type);
            } catch (ClassNotFoundException | LinkageError error) {
                if (ForgeTest.classes.contains(name)) ForgeTest.event("error", "text", ForgeTest.trace(error));
            }
        }
        JUnitCore core = new JUnitCore();
        core.addListener(new Listener());
        for (Class<?> type : found) {
            Request request = Request.aClass(type);
            if (!ForgeTest.methods.isEmpty() && !ForgeTest.classes.contains(type.getName())) request = request.filterWith(new Filter() {
                @Override public boolean shouldRun(Description d) {
                    if (d.isTest()) return ForgeTest.wanted(d.getClassName(), d.getMethodName()) || ForgeTest.wanted(type.getName(), d.getMethodName());
                    for (Description child : d.getChildren()) if (shouldRun(child)) return true;
                    return false;
                }
                @Override public String describe() { return "selected methods"; }
            });
            core.run(request);
        }
    }

    private static boolean test(Class<?> type) {
        if (Modifier.isAbstract(type.getModifiers()) || type.isInterface() || type.isAnnotation()) return false;
        if (type.isAnnotationPresent(RunWith.class) || junit.framework.TestCase.class.isAssignableFrom(type)) return true;
        for (Method method : type.getMethods()) if (method.isAnnotationPresent(org.junit.Test.class)) return true;
        return false;
    }

    private static final class Listener extends RunListener {
        private final Set<Description> bad = new HashSet<>();
        private long start;

        private static String name(Description d) { return d.getMethodName() == null ? "" : d.getMethodName(); }
        @Override public void testStarted(Description d) { start = System.nanoTime(); ForgeTest.started(d.getClassName(), name(d)); }
        @Override public void testFailure(Failure f) {
            Description d = f.getDescription();
            bad.add(d);
            ForgeTest.ended(d.getClassName(), name(d), "failed", time(), f.getException(), null);
        }
        @Override public void testAssumptionFailure(Failure f) {
            Description d = f.getDescription();
            bad.add(d);
            ForgeTest.ended(d.getClassName(), name(d), "skipped", time(), null, String.valueOf(f.getException().getMessage()));
        }
        @Override public void testIgnored(Description d) {
            org.junit.Ignore why = d.getAnnotation(org.junit.Ignore.class);
            ForgeTest.ended(d.getClassName(), name(d), "skipped", 0, null, why == null ? "" : why.value());
        }
        @Override public void testFinished(Description d) {
            if (!bad.remove(d)) ForgeTest.ended(d.getClassName(), name(d), "passed", time(), null, null);
        }
        private long time() { return start == 0 ? 0 : (System.nanoTime() - start) / 1000000; }
    }
}
