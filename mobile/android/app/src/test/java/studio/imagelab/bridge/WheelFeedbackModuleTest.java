package studio.imagelab.bridge;

import android.app.Activity;
import android.app.NotificationManager;
import android.media.AudioManager;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;
import com.facebook.react.bridge.BridgeReactContext;
import java.util.ArrayList;
import java.util.List;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.LooperMode;

import static org.junit.Assert.*;
import static org.robolectric.Shadows.shadowOf;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35)
@LooperMode(LooperMode.Mode.PAUSED)
public final class WheelFeedbackModuleTest {
    public static final class TestActivity extends Activity {
        boolean focused = true;
        @Override public boolean hasWindowFocus() { return focused; }
    }

    private static final class Sample implements WheelFeedbackModule.ClickSample {
        final Runnable callback;
        boolean loaded;
        int plays;
        int lastStoppedStream;
        int closes;
        Sample(Runnable callback) { this.callback = callback; }
        void finishLoad() { loaded = true; callback.run(); }
        @Override public boolean ready() { return loaded; }
        @Override public int play() { return ++plays; }
        @Override public void stop(int streamId) { lastStoppedStream = streamId; }
        @Override public void close() { closes++; }
    }

    private final List<Sample> samples = new ArrayList<>();
    private ActivityController<TestActivity> host;
    private BridgeReactContext context;
    private WheelFeedbackModule module;
    private NotificationManager notifications;
    private AudioManager audio;
    private View hapticView;
    private boolean failLoad;

    @Before public void setUp() {
        host = Robolectric.buildActivity(TestActivity.class).setup();
        context = new BridgeReactContext(host.get().getApplication());
        hapticView = host.get().getWindow().getDecorView();
        notifications = context.getSystemService(NotificationManager.class);
        audio = context.getSystemService(AudioManager.class);
        notifications.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
        audio.setRingerMode(AudioManager.RINGER_MODE_NORMAL);
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, 3, 0);
        shadowOf(audio).setIsStreamMute(AudioManager.STREAM_MUSIC, false);
        setting(Settings.System.SOUND_EFFECTS_ENABLED, false);
        setting(Settings.System.HAPTIC_FEEDBACK_ENABLED, true);
        module = new WheelFeedbackModule(context, (ignored, onReady) -> {
            if (failLoad) throw new IllegalStateException("no pool");
            Sample sample = new Sample(onReady);
            samples.add(sample);
            return sample;
        });
        module.initialize();
    }

    @After public void tearDown() {
        module.invalidate();
        drainUi();
        host.close();
    }

    @Test public void startupPreloadAndFreshFirstTickWhileColdPlayExactlyOnce() {
        drainUi();
        assertTrue(samples.isEmpty());
        context.onHostResume(host.get());
        assertEquals(1, samples.size()); // Before the camera route opens.
        Sample s = samples.get(0);
        module.prepareWithSound(true); drainUi();
        module.detentFromWheel("camera", true); drainUi();
        assertEquals(HapticFeedbackConstants.SEGMENT_TICK, lastHaptic());
        assertEquals(0, s.plays);
        SystemClock.sleep(40);
        s.finishLoad();
        assertEquals(1, s.plays); // Only audio is recovered, with no second haptic.
        SystemClock.sleep(59);
        module.detentFromWheel("focal", true); drainUi();
        assertEquals(1, s.plays); // Also rate-limited from actual deferred playback.
        tick();
        assertEquals(2, s.plays);
    }

    @Test public void coldLoadDropsStaleEventsAndNeverBurstsAcrossWheels() {
        Sample s = openPanel();
        tick();
        SystemClock.sleep(121);
        s.finishLoad();
        assertEquals(0, s.plays);
        tick();
        assertEquals(1, s.plays);
        module.detentFromWheel("focal", true); module.detentFromWheel("aperture", true); drainUi();
        assertEquals(1, s.plays);
        tick();
        assertEquals(2, s.plays);
    }

    @Test public void rapidColdCrossingsKeepAtMostOneEventAndRecheckDndAtLoadCompletion() {
        Sample first = openPanel();
        tick(); tick();
        first.finishLoad();
        assertEquals(1, first.plays);
        context.onHostPause(); context.onHostResume(host.get());
        Sample second = samples.get(1);
        tick();
        notifications.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY);
        second.finishLoad();
        assertEquals(0, second.plays);
        notifications.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
        assertEquals(0, second.plays); // No retroactive sound when DND ends.
        tick(); assertEquals(1, second.plays);
    }

    @Test public void systemTouchSoundIsIndependentButSilentVibrateMediaMuteAndAllDndStayQuiet() {
        Sample s = openPanel();
        s.finishLoad();
        setting(Settings.System.HAPTIC_FEEDBACK_ENABLED, false);
        tickWithoutHaptics();
        assertEquals(1, s.plays); // System touch sound was already disabled at setup.
        setting(Settings.System.HAPTIC_FEEDBACK_ENABLED, true);
        setting(Settings.System.SOUND_EFFECTS_ENABLED, true);
        tick();
        assertEquals(HapticFeedbackConstants.SEGMENT_TICK, lastHaptic());
        assertEquals(2, s.plays);
        for (int mode : new int[]{AudioManager.RINGER_MODE_SILENT, AudioManager.RINGER_MODE_VIBRATE}) {
            audio.setRingerMode(mode);
            tick();
            assertEquals(2, s.plays);
        }
        audio.setRingerMode(AudioManager.RINGER_MODE_NORMAL);
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, 0, 0);
        tick();
        assertEquals(2, s.plays);
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, 3, 0);
        shadowOf(audio).setIsStreamMute(AudioManager.STREAM_MUSIC, true);
        tick();
        assertEquals(2, s.plays);
        shadowOf(audio).setIsStreamMute(AudioManager.STREAM_MUSIC, false);
        for (int dnd : new int[]{NotificationManager.INTERRUPTION_FILTER_PRIORITY,
                NotificationManager.INTERRUPTION_FILTER_ALARMS, NotificationManager.INTERRUPTION_FILTER_NONE,
                NotificationManager.INTERRUPTION_FILTER_UNKNOWN}) {
            notifications.setInterruptionFilter(dnd);
            tickWithoutHaptics();
            assertEquals(2, s.plays);
        }
        notifications.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL);
        tick();
        assertEquals(3, s.plays);
    }

    @Test public void explicitOffClosesLoadedSampleButAllowsSystemHapticsAndIgnoresStaleLoad() {
        Sample first = openPanel();
        tick(); // Awaiting decode.
        module.prepareWithSound(false); drainUi();
        assertEquals(1, first.closes);
        first.finishLoad();
        assertEquals(0, first.plays);
        sentinelHaptic(); tick(); // A stale enabled event still cannot bypass the native panel setting.
        assertEquals(HapticFeedbackConstants.SEGMENT_TICK, lastHaptic());
        assertEquals(1, samples.size());
        module.prepareWithSound(true); drainUi();
        Sample second = samples.get(1);
        second.finishLoad();
        SystemClock.sleep(64); module.detentFromWheel("optic", false); drainUi();
        assertEquals(0, second.plays);
        tick(); assertEquals(1, second.plays);
    }

    @Test public void windowFocusPanelClosePauseDestroyAndInvalidatePreventPlayback() {
        Sample first = openPanel();
        tick(); // Awaiting decode.
        module.release(); drainUi();
        first.finishLoad();
        assertEquals(0, first.plays);
        assertEquals(0, first.closes); // Still warm when the camera panel is reopened.
        tickWithoutHaptics();
        module.prepareWithSound(true); drainUi();
        assertEquals(1, samples.size());
        host.get().focused = false;
        tickWithoutHaptics(); assertEquals(0, first.plays);
        host.get().focused = true;
        tick(); assertEquals(1, first.plays);
        context.onHostPause();
        assertEquals(1, first.closes);
        tickWithoutHaptics();
        context.onHostResume(host.get());
        assertEquals(2, samples.size());
        context.onHostDestroy();
        assertEquals(1, samples.get(1).closes);
        context.onHostResume(host.get());
        assertEquals(3, samples.size());
        module.invalidate(); drainUi();
        assertEquals(1, samples.get(2).closes);
        module.prepareWithSound(true); drainUi();
        tickWithoutHaptics();
        assertEquals(3, samples.size());
    }

    @Test public void closingPanelStopsLastStreamAndReopeningKeepsTheSampleWarmAndRateLimited() {
        Sample s = openPanel();
        s.finishLoad();
        tick();
        assertEquals(1, s.plays);
        module.release(); drainUi();
        assertEquals(1, s.lastStoppedStream);
        assertEquals(0, s.closes);
        module.prepareWithSound(true); drainUi();
        module.detentFromWheel("camera", true); drainUi();
        assertEquals(1, s.plays);
        tick();
        assertEquals(1, samples.size());
        assertEquals(2, s.plays);
    }

    @Test public void audioInitializationFailureDoesNotDisableHapticsOrRetryEveryTick() {
        failLoad = true;
        context.onHostResume(host.get());
        failLoad = false;
        module.prepareWithSound(true); drainUi();
        tick();
        assertEquals(HapticFeedbackConstants.SEGMENT_TICK, lastHaptic());
        assertTrue(samples.isEmpty());
        context.onHostPause(); context.onHostResume(host.get());
        assertEquals(1, samples.size());
    }

    private Sample openPanel() {
        context.onHostResume(host.get());
        module.prepareWithSound(true); drainUi();
        return samples.get(0);
    }
    private void setting(String key, boolean on) {
        Settings.System.putInt(context.getContentResolver(), key, on ? 1 : 0);
    }
    private int lastHaptic() { return shadowOf(hapticView).lastHapticFeedbackPerformed(); }
    private void sentinelHaptic() { hapticView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS); }
    private void drainUi() { shadowOf(Looper.getMainLooper()).idle(); }
    private void tick() { SystemClock.sleep(60); module.detentFromWheel("aperture", true); drainUi(); }
    private void tickWithoutHaptics() {
        sentinelHaptic(); tick();
        assertEquals(HapticFeedbackConstants.LONG_PRESS, lastHaptic());
    }
}
