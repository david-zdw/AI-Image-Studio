package studio.imagelab.bridge;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.SoundPool;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.Window;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.UiThreadUtil;
import com.facebook.react.common.LifecycleState;
import java.util.concurrent.atomic.AtomicBoolean;
import studio.imagelab.mobile.R;

/** One short, rate-limited UI effect shared across the four lens wheels. */
public final class WheelFeedbackModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
    private static final String TAG = "StudioWheelFeedback";
    // Match the JS gate; the 43 ms sample always finishes within one interval.
    private static final long MIN_INTERVAL_MS = 60;
    private static final long MAX_INPUT_AGE_MS = 120;
    private static final float CLICK_GAIN = 0.92f;

    interface ClickSample {
        boolean ready();
        int play();
        void stop(int streamId);
        void close();
    }

    interface ClickFactory {
        ClickSample open(Context context, Runnable onReady);
    }

    private final ReactApplicationContext context;
    private final ClickFactory clickFactory;
    private final AtomicBoolean pending = new AtomicBoolean();
    private volatile boolean invalidated;
    // Owned by the main thread, including the SoundPool load callback.
    private boolean panelOpen;
    private boolean soundEnabled = true;
    private boolean loadTried;
    private long lastDetent = -MIN_INTERVAL_MS;
    private long lastPlayback = -MIN_INTERVAL_MS;
    private long sampleGeneration;
    private int activeStream;
    private ClickSample sample;
    private ColdClick coldClick;

    private static final class ColdClick {
        final String wheel;
        final long postedAt;
        ColdClick(String wheel, long postedAt) { this.wheel = wheel; this.postedAt = postedAt; }
    }

    WheelFeedbackModule(ReactApplicationContext context) { this(context, PoolClick::new); }

    WheelFeedbackModule(ReactApplicationContext context, ClickFactory clickFactory) {
        super(context);
        this.context = context;
        this.clickFactory = clickFactory;
    }

    @Override public String getName() { return TAG; }

    @Override public void initialize() {
        super.initialize();
        context.addLifecycleEventListener(this);
        // Also covers module initialization after the first host resume.
        UiThreadUtil.runOnUiThread(this::preload);
    }

    // Preserve the previous bridge for hosts with an older JS bundle.
    @ReactMethod public void prepare() { prepareWithSound(true); }
    @ReactMethod public void detent() { detentFromWheel("", true); }

    @ReactMethod public void prepareWithSound(boolean enabled) {
        UiThreadUtil.runOnUiThread(() -> {
            if (invalidated) return;
            panelOpen = true;
            soundEnabled = enabled;
            if (enabled) preload();
            else clearSample();
        });
    }

    @ReactMethod public void release() {
        UiThreadUtil.runOnUiThread(() -> {
            panelOpen = false;
            coldClick = null;
            if (sample != null && activeStream != 0) {
                try { sample.stop(activeStream); }
                catch (RuntimeException unavailable) { /* Teardown must not crash the host. */ }
            }
            activeStream = 0;
            // Keep the tiny decoded sample until backgrounding so reopening is warm.
            // Retain the rate gate too: close/reopen must not create back-to-back clicks.
        });
    }

    @ReactMethod public void detentFromWheel(String wheel, boolean enabled) {
        if (invalidated || !pending.compareAndSet(false, true)) return;
        long postedAt = SystemClock.uptimeMillis();
        UiThreadUtil.runOnUiThread(() -> {
            try { playDetent(wheel, enabled, postedAt); }
            finally { pending.set(false); }
        });
    }

    private boolean resumed() {
        return !invalidated && context.getLifecycleState() == LifecycleState.RESUMED;
    }

    private View focusedDecor() {
        if (!resumed() || !panelOpen) return null;
        Activity activity = getCurrentActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || !activity.hasWindowFocus()) return null;
        Window window = activity.getWindow();
        View decor = window == null ? null : window.peekDecorView();
        return decor != null && decor.isAttachedToWindow() ? decor : null;
    }

    private void preload() {
        if (!resumed() || !soundEnabled || loadTried) return;
        loadTried = true;
        long generation = ++sampleGeneration;
        try { sample = clickFactory.open(context, () -> onSampleReady(generation)); }
        catch (RuntimeException unavailable) { Log.w(TAG, "detent sample unavailable"); }
    }

    private void onSampleReady(long generation) {
        if (generation != sampleGeneration) return;
        ColdClick click = coldClick;
        coldClick = null;
        if (click == null || SystemClock.uptimeMillis() - click.postedAt > MAX_INPUT_AGE_MS ||
                !soundEnabled || focusedDecor() == null || !interruptionsAllowed()) return;
        try {
            if (soundBlockedReason() == null) playReadyClick(click.wheel, click.postedAt, true);
        } catch (RuntimeException unavailable) { Log.w(TAG, "deferred detent unavailable"); }
    }

    private void playDetent(String wheel, boolean eventSoundEnabled, long postedAt) {
        long now = SystemClock.uptimeMillis();
        if (now - postedAt > MAX_INPUT_AGE_MS || now - lastDetent < MIN_INTERVAL_MS) return;
        View decor = focusedDecor();
        if (decor == null) return;
        lastDetent = now;

        if (!interruptionsAllowed()) {
            coldClick = null;
            debug("blocked wheel=" + wheel + " reason=dnd");
            return;
        }
        try {
            if (Settings.System.getInt(context.getContentResolver(), Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) != 0) {
                int effect = Build.VERSION.SDK_INT >= 34
                    ? HapticFeedbackConstants.SEGMENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
                decor.performHapticFeedback(effect); // No IGNORE flags.
            }
        } catch (RuntimeException unavailable) { /* Optional feedback. */ }

        try {
            String reason = soundEnabled && eventSoundEnabled ? soundBlockedReason() : "app-off";
            if (reason != null) {
                coldClick = null;
                debug("blocked wheel=" + wheel + " reason=" + reason);
                return;
            }
            preload();
            if (sample == null) return;
            if (sample.ready()) playReadyClick(wheel, postedAt, false);
            // Only keep one *fresh* cross-dial event during cold load. No backlog or late burst.
            else coldClick = new ColdClick(wheel, postedAt);
        } catch (RuntimeException unavailable) { Log.w(TAG, "detent playback unavailable"); }
    }

    private void playReadyClick(String wheel, long postedAt, boolean coldStart) {
        long now = SystemClock.uptimeMillis();
        if (sample == null || !sample.ready() || now - lastPlayback < MIN_INTERVAL_MS) return;
        int streamId = sample.play();
        if (streamId != 0) {
            activeStream = streamId;
            lastPlayback = now;
        }
        debug("play wheel=" + wheel + " stream=" + streamId + " ageMs=" + (now - postedAt) + " cold=" + coldStart);
    }

    private boolean interruptionsAllowed() {
        try {
            NotificationManager notifications = context.getSystemService(NotificationManager.class);
            // Even priority-only DND is quiet. Unknown/unavailable policy fails closed.
            return notifications != null && notifications.getCurrentInterruptionFilter()
                == NotificationManager.INTERRUPTION_FILTER_ALL;
        } catch (RuntimeException unavailable) { return false; }
    }

    private String soundBlockedReason() {
        AudioManager audio = context.getSystemService(AudioManager.class);
        if (audio == null) return "no-audio-service";
        // App-owned effect uses the same stream checked here (USAGE_MEDIA -> STREAM_MUSIC).
        // Do not request focus, set volume/routing, or read the unrelated system touch-sound toggle.
        if (audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return "ringer";
        if (audio.isStreamMute(AudioManager.STREAM_MUSIC) || audio.getStreamVolume(AudioManager.STREAM_MUSIC) <= 0) return "media-mute";
        return null;
    }

    private void clearSample() {
        coldClick = null;
        ++sampleGeneration;
        ClickSample previous = sample;
        sample = null;
        activeStream = 0;
        loadTried = false;
        lastDetent = -MIN_INTERVAL_MS;
        lastPlayback = -MIN_INTERVAL_MS;
        if (previous != null) {
            try { previous.close(); }
            catch (RuntimeException unavailable) { /* Teardown must not crash the host. */ }
        }
    }

    @Override public void onHostResume() { preload(); }
    @Override public void onHostPause() { clearSample(); }
    @Override public void onHostDestroy() { panelOpen = false; clearSample(); }

    @Override public void invalidate() {
        invalidated = true;
        context.removeLifecycleEventListener(this);
        UiThreadUtil.runOnUiThread(this::clearSample);
        super.invalidate();
    }

    private static void debug(String message) {
        if (Log.isLoggable(TAG, Log.DEBUG)) Log.d(TAG, message);
    }

    private static final class PoolClick implements ClickSample {
        private final SoundPool pool;
        private final int sampleId;
        private final Runnable onReady;
        private boolean ready;

        PoolClick(Context context, Runnable onReady) {
            this.onReady = onReady;
            AudioAttributes attributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            pool = new SoundPool.Builder().setMaxStreams(1).setAudioAttributes(attributes).build();
            try {
                pool.setOnLoadCompleteListener(this::loaded);
                sampleId = pool.load(context, R.raw.studio_wheel_detent, 1);
                if (sampleId == 0) throw new IllegalStateException("SoundPool rejected detent resource");
            } catch (RuntimeException unavailable) {
                pool.release();
                throw unavailable;
            }
        }

        private void loaded(SoundPool source, int id, int status) {
            if (id != sampleId) return;
            ready = status == 0;
            debug("loaded sample=" + id + " status=" + status);
            if (ready) onReady.run();
            else Log.w(TAG, "detent decode failed status=" + status);
        }

        @Override public boolean ready() { return ready; }
        @Override public int play() { return pool.play(sampleId, CLICK_GAIN, CLICK_GAIN, 1, 0, 1f); }
        @Override public void stop(int streamId) { pool.stop(streamId); }
        @Override public void close() {
            ready = false;
            try { pool.setOnLoadCompleteListener(null); }
            finally { pool.release(); }
        }
    }
}
