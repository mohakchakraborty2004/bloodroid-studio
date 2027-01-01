// JUnit 5 and every other engine of the JUnit Platform, with JUnit 4 tests
// when the project has the vintage engine, as in Gradle.
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.platform.engine.DiscoverySelector;
import org.junit.platform.engine.FilterResult;
import org.junit.platform.engine.TestExecutionResult;
import org.junit.platform.engine.TestSource;
import org.junit.platform.engine.discovery.DiscoverySelectors;
import org.junit.platform.engine.support.descriptor.ClassSource;
import org.junit.platform.engine.support.descriptor.MethodSource;
import org.junit.platform.launcher.Launcher;
import org.junit.platform.launcher.PostDiscoveryFilter;
import org.junit.platform.launcher.TestExecutionListener;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.TestPlan;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

public final class ForgeTestPlatform {
    public static void run(List<String> names) {
        List<DiscoverySelector> selectors = new ArrayList<>();
        for (String name : names) selectors.add(DiscoverySelectors.selectClass(name));
        LauncherDiscoveryRequestBuilder request = LauncherDiscoveryRequestBuilder.request().selectors(selectors);
        if (!ForgeTest.methods.isEmpty()) request.filters((PostDiscoveryFilter) test -> {
            TestSource source = test.getSource().orElse(null);
            return FilterResult.includedIf(!(source instanceof MethodSource m) || ForgeTest.wanted(m.getClassName(), m.getMethodName()));
        });
        Launcher launcher = LauncherFactory.create();
        launcher.execute(request.build(), new Listener());
    }

    private static final class Listener implements TestExecutionListener {
        private final Map<String, Long> starts = new HashMap<>();
        private TestPlan plan;

        @Override public void testPlanExecutionStarted(TestPlan plan) { this.plan = plan; }

        private static String type(TestIdentifier test) {
            TestSource source = test.getSource().orElse(null);
            if (source instanceof MethodSource m) return m.getClassName();
            if (source instanceof ClassSource c) return c.getClassName();
            return "";
        }

        // A repeated or parameterized test shows its invocation after the method.
        private static String name(TestIdentifier test) {
            if (test.getSource().orElse(null) instanceof MethodSource m) {
                String shown = test.getDisplayName();
                return shown.startsWith("[") || shown.startsWith("repetition ") ? m.getMethodName() + "[" + shown + "]" : m.getMethodName();
            }
            return "";
        }

        @Override public void executionStarted(TestIdentifier test) {
            starts.put(test.getUniqueId(), System.nanoTime());
            if (test.isTest()) ForgeTest.started(type(test), name(test));
        }

        @Override public void executionFinished(TestIdentifier test, TestExecutionResult result) {
            Throwable error = result.getThrowable().orElse(null);
            long ms = (System.nanoTime() - starts.getOrDefault(test.getUniqueId(), System.nanoTime())) / 1000000;
            boolean good = result.getStatus() == TestExecutionResult.Status.SUCCESSFUL;
            // A failure outside a test, such as in @BeforeAll, counts as one.
            if (!test.isTest() && (good || type(test).isEmpty() && error == null)) return;
            boolean skip = result.getStatus() == TestExecutionResult.Status.ABORTED;
            ForgeTest.ended(type(test), name(test), good ? "passed" : skip ? "skipped" : "failed", ms, skip ? null : error, skip && error != null ? error.getMessage() : null);
        }

        @Override public void executionSkipped(TestIdentifier test, String reason) {
            if (test.isTest()) { ForgeTest.ended(type(test), name(test), "skipped", 0, null, reason); return; }
            for (TestIdentifier child : plan.getDescendants(test)) {
                if (child.isTest()) ForgeTest.ended(type(child), name(child), "skipped", 0, null, reason);
            }
        }
    }
}
