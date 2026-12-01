package studio.imagelab.bridge;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.RecordingCanvas;
import android.graphics.RenderNode;
import android.view.View;
import android.view.ViewGroup;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsForTests;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.views.view.ReactViewGroup;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import static org.junit.Assert.*;
import static studio.imagelab.bridge.AcrylicMaterial.CONTACT_OUTSET_DP;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35, qualifiers = "mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public final class AcrylicContactShadowTest {
    @Test public void contactEdgeAtMdpi() { verifyContact(); }
    @Test @Config(qualifiers = "hdpi") public void contactEdgeAtHdpi() { verifyContact(); }
    @Test @Config(qualifiers = "xxhdpi") public void contactEdgeAtXxhdpi() { verifyContact(); }

    private static void verifyContact() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            ReactNativeFeatureFlagsForTests.INSTANCE.setUp();
            DisplayMetricsHolder.initDisplayMetrics(activity);
            var context = new ThemedReactContext(new BridgeReactContext(activity.getApplication()), activity, null, 1);
            float scale = activity.getResources().getDisplayMetrics().density;
            // Real AcrylicView under the same two React parent boundaries as Home, not a
            // reimplementation of its shader. The larger parent captures the outside pixels.
            int[][] sizes = {{354, 426, 28}, {354, 154, 20}, {241, 44, 22}, {44, 44, 22}};
            for (int[] spec : sizes) {
                int w = Math.round(spec[0] * scale), h = Math.round(spec[1] * scale);
                int inset = Math.round(CONTACT_OUTSET_DP * scale), pad = Math.round(24 * scale);
                var board = new ReactViewGroup(context);
                var homeFace = new ReactViewGroup(context);
                board.setOverflow("visible");
                homeFace.setOverflow("visible");
                board.layout(0, 0, w + 2 * pad, h + 2 * pad);
                add(board, homeFace, pad, pad, w, h);
                var shadow = new AcrylicView(context);
                shadow.setVariant("contactShadow");
                shadow.setRadius(spec[2]);
                add(homeFace, shadow, -inset, -inset, w + 2 * inset, h + 2 * inset);
                float depth = spec[2] == 22 ? 1 : .46f;
                shadow.setShadowDepth(depth);
                for (String tone : new String[]{"mist", "daiqing", "amber"}) for (boolean dark : new boolean[]{false, true}) {
                    shadow.setTone(tone);
                    shadow.setDark(dark);
                    var pixels = Bitmap.createBitmap(board.getWidth(), board.getHeight(), Bitmap.Config.ARGB_8888);
                    board.draw(new Canvas(pixels));
                    String name = spec[0] + "x" + spec[1] + " / " + scale + " / " + tone + " / " + dark;
                    assertEquals(name, 0, Color.alpha(pixels.getPixel(pad + w / 2, pad + h / 2)));
                    double mx = pad + w / 2.0, my = pad + h / 2.0;
                    double radius = Math.min(spec[2] * scale, Math.min(w, h) / 2.0);
                    double diag = Math.sqrt(.5);
                    // Measure distance normal to the painted perimeter (edge and corners),
                    // comparing opposite edges and multiple samples within the fade.
                    int[] top = profile(pixels, mx, pad, 0, -1, scale);
                    int[] bottom = profile(pixels, mx, pad + h, 0, 1, scale);
                    int[] left = profile(pixels, pad, my, -1, 0, scale);
                    int[] right = profile(pixels, pad + w, my, 1, 0, scale);
                    int[] upperArc = profile(pixels, pad + radius * (1 - diag), pad + radius * (1 - diag), -diag, -diag, scale);
                    int[] lowerArc = profile(pixels, pad + w - radius * (1 - diag), pad + h - radius * (1 - diag), diag, diag, scale);
                    verifyRollOff(name + " top", top, dark, depth);
                    verifyRollOff(name + " bottom", bottom, dark, depth);
                    verifyRollOff(name + " left", left, dark, depth);
                    verifyRollOff(name + " right", right, dark, depth);
                    verifyRollOff(name + " upper corner", upperArc, dark, depth);
                    verifyRollOff(name + " lower corner", lowerArc, dark, depth);
                    for (int i = 0; i < top.length; i++) {
                        assertTrue(name + " no pulled-down band", Math.abs(top[i] - bottom[i]) <= 2);
                        assertTrue(name + " horizontal balance", Math.abs(left[i] - right[i]) <= 2);
                        assertTrue(name + " corner balance", Math.abs(upperArc[i] - lowerArc[i]) <= 2);
                    }
                    int tint = pixels.getPixel(pad + w / 2, pad - 1);
                    if (dark) assertEquals(name + " dark shadow", 0, tint & 0xffffff);
                    else assertNotEquals(name + " daylight uses tinted shadow ink", 0, tint & 0xffffff);
                    pixels.recycle();
                }
                // Exercise Android's hardware RecordingCanvas path separately. Local Robolectric
                // does not make a physical GPU observable; the alpha checks above use native Skia.
                var node = new RenderNode("home contact shadow");
                node.setPosition(0, 0, board.getWidth(), board.getHeight());
                RecordingCanvas accelerated = node.beginRecording();
                assertTrue(accelerated.isHardwareAccelerated());
                assertEquals(View.LAYER_TYPE_NONE, shadow.getLayerType());
                board.draw(accelerated);
                node.endRecording();
                assertTrue(node.hasDisplayList());
                node.discardDisplayList();
            }
        }
    }

    private static void verifyRollOff(String name, int[] alpha, boolean dark, float depth) {
        String detail = name + " samples " + java.util.Arrays.toString(alpha);
        assertTrue(detail, alpha[0] >= (dark ? 20 : 6) * depth);
        assertTrue(detail, alpha[0] <= (dark ? 62 : 22) * depth + 1);
        assertTrue(detail, alpha[0] > alpha[1] && alpha[1] > alpha[2] && alpha[2] > alpha[3]);
        assertTrue(detail, alpha[2] <= .55f * alpha[0]);
        assertEquals(detail, 0, alpha[4]);
        assertEquals(detail, 0, alpha[5]);
    }

    private static int[] profile(Bitmap pixels, double x, double y, double nx, double ny, float scale) {
        double[] offsets = {.5, 2.5, 4.25, 6, 7.5, 10}; // dp measured outward from the face
        int[] profile = new int[offsets.length];
        for (int i = 0; i < profile.length; i++) {
            double d = offsets[i] * scale;
            // At an exact pixel boundary, round toward the face on both sides.
            // floor alone samples e.g. 5.5 px above and 6.5 px below for a 6 px offset.
            int px = nx > 0 ? (int)Math.ceil(x + nx * d) - 1 : (int)Math.floor(x + nx * d);
            int py = ny > 0 ? (int)Math.ceil(y + ny * d) - 1 : (int)Math.floor(y + ny * d);
            profile[i] = Color.alpha(pixels.getPixel(px, py));
        }
        return profile;
    }

    private static void add(ViewGroup host, View view, int x, int y, int w, int h) {
        host.addView(view, new ViewGroup.LayoutParams(w, h));
        view.layout(x, y, x + w, y + h);
    }
}
