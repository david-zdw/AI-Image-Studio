package studio.imagelab.bridge;

import android.app.Activity;
import android.content.Context;
import android.graphics.Insets;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.bridge.JavaScriptModule;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.Implementation;
import org.robolectric.annotation.Implements;
import org.robolectric.annotation.LooperMode;
import org.robolectric.shadows.ShadowViewRootImpl;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35, shadows = ImeWindowModuleTest.WindowInsetsShadow.class)
@LooperMode(LooperMode.Mode.PAUSED)
public final class ImeWindowModuleTest {
    @Implements(className = "android.view.ViewRootImpl", isInAndroidSdk = false)
    public static class WindowInsetsShadow extends ShadowViewRootImpl {
        private WindowInsets insets;
        private int rootReads;
        @Implementation @Override protected WindowInsets getWindowInsets(boolean force) {
            if (insets == null) return super.getWindowInsets(force);
            rootReads++;
            return insets;
        }
    }

    private static WindowInsetsShadow rootShadow(View view) {
        Object root = org.robolectric.util.ReflectionHelpers.callInstanceMethod(view, "getViewRootImpl");
        return org.robolectric.shadow.api.Shadow.extract(root);
    }

    private static final class RecordingContext extends BridgeReactContext {
        final List<Boolean> events = new ArrayList<>();
        RecordingContext(Context context) { super(context); }
        @Override public boolean hasActiveReactInstance() { return true; }
        @Override public <T extends JavaScriptModule> T getJSModule(Class<T> jsInterface) {
            // Qualify the interface: BridgeReactContext also inherits a type with this name.
            DeviceEventManagerModule.RCTDeviceEventEmitter emitter = (name, data) -> {
                assertEquals(ImeWindowModule.EVENT, name);
                assertTrue(data instanceof Boolean);
                events.add((Boolean) data);
            };
            return jsInterface.cast(emitter);
        }
    }

    @Test public void legacyApi24To29ComparesWindowCoordinatesAndExcludesNavigation() {
        // A lower split-screen window ends at screen Y=1500, not at its own height.
        assertFalse(ImeWindowModule.legacyVisible(1500, 1428, 72, 72, 2f));
        assertTrue(ImeWindowModule.legacyVisible(1500, 1150, 72, 72, 2f));
        // A resized decor can have no frame delta; the system bottom inset can still carry the IME.
        assertTrue(ImeWindowModule.legacyVisible(900, 900, 352, 72, 2f));
        // Either input carries the total occlusion: do not add the two measurements.
        assertFalse(ImeWindowModule.legacyVisible(1500, 1350, 150, 72, 2f));
        assertFalse(ImeWindowModule.legacyVisible(1500, 1308, 72, 72, 2f));
        assertTrue(ImeWindowModule.legacyVisible(1500, 1307, 72, 72, 2f));
        // Before insets are available, an empty visible frame must not look like a full-window IME.
        assertFalse(ImeWindowModule.legacyVisible(1500, 0, 0, 0, 2f));
        assertTrue(ImeWindowModule.legacyVisible(1500, 1100, 0, 0, 2f));
    }

    @Test public void api30PlusUsesVisibilityNotOcclusionAndDetectsHideWithoutRnEvent() {
        try (ActivityController<Activity> host = Robolectric.buildActivity(Activity.class).setup()) {
            RecordingContext context = new RecordingContext(host.get().getApplication());
            ImeWindowModule module = new ImeWindowModule(context);
            module.initialize();
            try {
                View decor = host.get().getWindow().getDecorView();
                assertTrue(decor.isAttachedToWindow());
                setInsets(decor, true, 0, 48); // Floating IME: visible with no bottom occlusion.
                context.onHostResume(host.get());
                module.observeWindow();
                drainUi();
                assertEquals(List.of(true), context.events);
                layout(decor);
                assertEquals(List.of(true), context.events); // Layout without change is deduplicated.

                setInsets(decor, false, 0, 240); // Large navigation inset is not IME visibility.
                layout(decor);
                assertEquals(List.of(true, false), context.events); // No RN keyboard callback.
                module.refreshWindow();
                drainUi();
                assertEquals(List.of(true, false, false), context.events); // Explicit snapshot.
            } finally {
                module.invalidate();
                drainUi();
            }
        }
    }

    @Test public void insetsOnlyShowIsDispatchedAndSilentHideIsResampledOnlyWhileVisible() {
        try (ActivityController<Activity> host = Robolectric.buildActivity(Activity.class).setup()) {
            RecordingContext context = new RecordingContext(host.get().getApplication());
            ImeWindowModule module = new ImeWindowModule(context);
            module.initialize();
            try {
                ViewGroup decor = (ViewGroup) host.get().getWindow().getDecorView();
                int childCount = decor.getChildCount();
                setInsets(decor, false, 0, 48);
                context.onHostResume(host.get());
                module.observeWindow();
                drainUi();
                assertEquals(childCount + 1, decor.getChildCount());
                View probe = decor.getChildAt(childCount);
                assertEquals(0, probe.getLayoutParams().width);
                assertEquals(0, probe.getLayoutParams().height);
                assertEquals(View.IMPORTANT_FOR_ACCESSIBILITY_NO, probe.getImportantForAccessibility());

                WindowInsets floating = setInsets(decor, true, 0, 48);
                assertEquals(floating, probe.dispatchApplyWindowInsets(floating));
                assertEquals("insets alone must wake sampling", List.of(false, true), context.events);
                setInsets(decor, false, 0, 48);
                assertEquals(List.of(false, true), context.events);
                shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(200));
                assertEquals("visible-only timer must catch silent hide", List.of(false, true, false), context.events);

                WindowInsetsShadow sample = rootShadow(decor);
                int readsAfterHide = sample.rootReads;
                shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(400));
                assertEquals("timer must not read root insets while hidden", readsAfterHide, sample.rootReads);
                WindowInsets docked = setInsets(decor, true, 300, 48);
                probe.dispatchApplyWindowInsets(docked);
                assertEquals(List.of(false, true, false, true), context.events);
                context.onHostPause();
                assertEquals(childCount, decor.getChildCount());
                shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(400));
                assertEquals(List.of(false, true, false, true, false), context.events);
            } finally {
                module.invalidate();
                drainUi();
            }
        }
    }

    @Test public void pauseUnbindsOldDecorAndResumeRebindsToTheCurrentActivity() {
        try (ActivityController<Activity> first = Robolectric.buildActivity(Activity.class).setup();
             ActivityController<Activity> second = Robolectric.buildActivity(Activity.class).setup()) {
            RecordingContext context = new RecordingContext(first.get().getApplication());
            ImeWindowModule module = new ImeWindowModule(context);
            module.initialize();
            try {
                View oldDecor = first.get().getWindow().getDecorView();
                View newDecor = second.get().getWindow().getDecorView();
                setInsets(oldDecor, true, 300, 48);
                setInsets(newDecor, true, 0, 48);
                context.onHostResume(first.get());
                module.observeWindow();
                drainUi();
                context.onHostPause();
                assertEquals(List.of(true, false), context.events);
                context.onHostResume(second.get());
                assertEquals(List.of(true, false, true), context.events);

                setInsets(newDecor, false, 0, 48);
                layout(oldDecor);
                assertEquals("paused decor must not sample the new host", List.of(true, false, true), context.events);
                layout(newDecor);
                assertEquals(List.of(true, false, true, false), context.events);

                module.stopWindow();
                drainUi();
                setInsets(newDecor, true, 300, 48);
                module.refreshWindow();
                drainUi();
                layout(newDecor);
                context.onHostPause();
                context.onHostResume(second.get());
                assertEquals(List.of(true, false, true, false), context.events);
                module.observeWindow();
                drainUi();
                assertEquals(List.of(true, false, true, false, true), context.events);
            } finally {
                module.invalidate();
                drainUi();
            }
        }
    }

    private static WindowInsets setInsets(View view, boolean imeVisible, int imeBottom, int navigationBottom) {
        return rootShadow(view).insets = new WindowInsets.Builder()
                .setInsets(WindowInsets.Type.navigationBars(), Insets.of(0, 0, 0, navigationBottom))
                .setVisible(WindowInsets.Type.navigationBars(), true)
                .setInsets(WindowInsets.Type.ime(), Insets.of(0, 0, 0, imeBottom))
                .setVisible(WindowInsets.Type.ime(), imeVisible)
                .build();
    }

    private static void layout(View view) {
        view.getViewTreeObserver().dispatchOnGlobalLayout();
    }

    private static void drainUi() { shadowOf(Looper.getMainLooper()).idle(); }
}
