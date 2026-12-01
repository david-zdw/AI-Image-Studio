package studio.imagelab.bridge;

import android.app.Activity;
import android.graphics.Rect;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowInsets;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.common.LifecycleState;
import com.facebook.react.modules.core.DeviceEventManagerModule;

/** Observe the host window, not editor focus. Never consume insets or adjust the window. */
public final class ImeWindowModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    static final String EVENT = "studioImeVisibility";
    private static final long VISIBLE_RESAMPLE_MS = 200;
    private final ReactApplicationContext context;
    private final Rect visibleFrame = new Rect();
    private final int[] position = new int[2];
    private final ViewTreeObserver.OnGlobalLayoutListener layoutListener = () -> sample(false);
    private final ViewTreeObserver.OnWindowFocusChangeListener focusListener = focused -> { if (focused) sample(true); };
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable resample = () -> { resampleScheduled = false; sample(false); };
    // UI thread only. Never retain a previous Activity across pause/destroy.
    private View decor;
    private View insetsProbe;
    private boolean resampleScheduled;
    private boolean observing;
    private volatile boolean disposed;
    private Boolean last;

    ImeWindowModule(ReactApplicationContext context) { super(context); this.context = context; }
    @Override public String getName() { return "StudioImeWindow"; }
    @Override public void initialize() { super.initialize(); context.addLifecycleEventListener(this); }

    @ReactMethod public void observeWindow() {
        UiThreadUtil.runOnUiThread(() -> { if (!disposed) { observing = true; bind(); } });
    }
    @ReactMethod public void refreshWindow() {
        // RN show/hide callbacks wake an OEM window which did not lay out again.
        // Their payload/focus is deliberately not used as the source of truth.
        UiThreadUtil.runOnUiThread(() -> { if (observing && !disposed) bind(); });
    }
    @ReactMethod public void stopWindow() {
        UiThreadUtil.runOnUiThread(() -> { observing = false; unbind(); last = null; });
    }
    @Override public void onHostResume() { if (observing && !disposed) bind(); }
    @Override public void onHostPause() { unbind(); if (observing && !disposed) publish(false, false); }
    @Override public void onHostDestroy() { onHostPause(); }
    @Override public void invalidate() {
        disposed = true;
        context.removeLifecycleEventListener(this);
        UiThreadUtil.runOnUiThread(() -> { observing = false; unbind(); });
        super.invalidate();
    }
    private void bind() {
        Activity a = getCurrentActivity();
        Window w = a == null || a.isFinishing() || a.isDestroyed() ? null : a.getWindow();
        View next = context.getLifecycleState() == LifecycleState.RESUMED && w != null ? w.getDecorView() : null;
        if (decor != next) {
            unbind(); decor = next;
            if (decor != null) {
                ViewTreeObserver tree = decor.getViewTreeObserver();
                tree.addOnGlobalLayoutListener(layoutListener);
                tree.addOnWindowFocusChangeListener(focusListener);
                if (Build.VERSION.SDK_INT >= 30 && decor instanceof ViewGroup) addInsetsProbe((ViewGroup) decor);
            }
        }
        sample(true);
    }
    private void addInsetsProbe(ViewGroup host) {
        // An independent zero-size decor child lets insets-only changes wake us without
        // replacing a listener on the RN root, claiming inset space, or consuming insets.
        View probe = new View(host.getContext());
        probe.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        probe.setOnApplyWindowInsetsListener((view, insets) -> {
            if (view == insetsProbe && observing && !disposed && host.isAttachedToWindow()) sample(false);
            return insets;
        });
        insetsProbe = probe;
        host.addView(probe, new ViewGroup.LayoutParams(0, 0));
        if (host.isAttachedToWindow()) probe.requestApplyInsets();
    }
    private void unbind() {
        setResampling(false);
        if (decor == null) return;
        ViewTreeObserver tree = decor.getViewTreeObserver();
        if (tree.isAlive()) { tree.removeOnGlobalLayoutListener(layoutListener); tree.removeOnWindowFocusChangeListener(focusListener); }
        View probe = insetsProbe;
        insetsProbe = null;
        if (probe != null) {
            probe.setOnApplyWindowInsetsListener(null);
            if (probe.getParent() instanceof ViewGroup) ((ViewGroup) probe.getParent()).removeView(probe);
        }
        decor = null;
    }
    private void sample(boolean force) {
        if (!observing || disposed) return;
        boolean visible = false;
        View v = decor;
        if (v != null && v.isAttachedToWindow()) {
            WindowInsets insets = v.getRootWindowInsets();
            if (Build.VERSION.SDK_INT >= 30 && insets != null) {
                // Floating keyboards may occlude zero bottom pixels; the visibility bit still wins.
                visible = insets.isVisible(WindowInsets.Type.ime());
            } else {
                v.getWindowVisibleDisplayFrame(visibleFrame); v.getLocationOnScreen(position);
                visible = legacyVisible(position[1] + v.getHeight(), visibleFrame.bottom,
                    insets == null ? 0 : insets.getSystemWindowInsetBottom(),
                    insets == null ? 0 : insets.getStableInsetBottom(), v.getResources().getDisplayMetrics().density);
            }
        }
        // Catch OEMs that miss BOTH the decor wakeups and RN's hide. No timer while hidden.
        setResampling(visible);
        publish(visible, force);
    }
    private void setResampling(boolean visible) {
        if (visible && !resampleScheduled) resampleScheduled = ui.postDelayed(resample, VISIBLE_RESAMPLE_MS);
        else if (!visible && resampleScheduled) { ui.removeCallbacks(resample); resampleScheduled = false; }
    }
    static boolean legacyVisible(int windowBottom, int frameBottom, int insetBottom, int stableBottom, float density) {
        // Compare only within THIS window, not against the physical display or a previous orientation.
        // Exclude stable system navigation/letterboxing from both available measurements.
        int occlusion = Math.max(insetBottom, frameBottom > 0 ? Math.max(0, windowBottom - frameBottom) : 0);
        return occlusion - Math.max(stableBottom, 0) > 60f * Math.max(.5f, density);
    }
    private void publish(boolean value, boolean force) {
        if (!force && last != null && last == value) return;
        last = value;
        if (context.hasActiveReactInstance()) context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(EVENT, value);
    }
}
