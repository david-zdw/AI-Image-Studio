package studio.imagelab.bridge;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.view.ViewGroup;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsForTests;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.facebook.react.uimanager.LengthPercentage;
import com.facebook.react.uimanager.LengthPercentageType;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.style.BorderRadiusProp;
import com.facebook.react.views.view.ReactViewGroup;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 35, qualifiers = "mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public final class AcrylicCardRasterTest {
    @Test public void nightCardsKeepTheirRimAtMdpi() { verifyRim(); }
    @Test @Config(qualifiers = "hdpi") public void nightCardsKeepTheirRimAtHdpi() { verifyRim(); }
    @Test @Config(qualifiers = "xxhdpi") public void nightCardsKeepTheirRimAtXxhdpi() { verifyRim(); }

    private static void verifyRim() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            ReactNativeFeatureFlagsForTests.INSTANCE.setUp();
            DisplayMetricsHolder.initDisplayMetrics(activity);
            var react = new BridgeReactContext(activity.getApplication());
            var context = new ThemedReactContext(react, activity, null, 1);
            float density = activity.getResources().getDisplayMetrics().density;
            int[][] cases = {{152, 144, 14}, {360, 114, 20}, {188, 52, 28}, {88, 36, 0}, {52, 28, 14}};
            for (int[] spec : cases) {
                int w = Math.round(spec[0] * density), h = Math.round(spec[1] * density);
                float r = Math.min(spec[2] * density, Math.min(w,h) * .5f);
                var host = new ReactViewGroup(context);
                host.setOverflow("hidden");
                host.setBorderRadius(BorderRadiusProp.BORDER_RADIUS, new LengthPercentage(spec[2], LengthPercentageType.POINT));
                host.layout(0, 0, w, h);
                var face = new AcrylicView(context);
                var edge = new AcrylicView(context);
                for (AcrylicView layer : new AcrylicView[]{face, edge}) {
                    layer.setDark(true);
                    layer.setRadius(spec[2]);
                }
                edge.setLayer("edge");
                add(host, face, w, h);
                // As in CaseCard, an opaque cover reaches the top and side edges. This is not
                // a render of an isolated leaf: the RN parent clip and sibling order both matter.
                var cover = new View(context);
                cover.setBackgroundColor(0xff566675);
                add(host, cover, w, h * 2 / 3);
                Bitmap rimUnderCover = raster(host);
                face.setLayer("face");
                Bitmap noRim = raster(host);
                add(host, edge, w, h);
                Bitmap rendered = raster(host);
                String name = spec[0] + "x" + spec[1] + " r" + spec[2] + " @" + density;
                assertEquals(name + " old order hides the top rim", 0, edge(rimUnderCover, noRim, w*.5, 0, 0, -1, density));
                rimUnderCover.recycle();
                assertEquals(name + " cover center", noRim.getPixel(w / 2, h / 2), rendered.getPixel(w / 2, h / 2));
                assertEquals(name + " uncovered center", noRim.getPixel(w / 2, h - h / 5), rendered.getPixel(w / 2, h - h / 5));
                assertLoop(rendered, noRim, r, density, name);
                noRim.recycle();
                rendered.recycle();
            }
        }
    }

    private static void assertLoop(Bitmap image, Bitmap face, float r, float density, String name) {
        int w = image.getWidth(), h = image.getHeight();
        for (int y = (int)Math.ceil(r); y < h - r; y++) {
            assertSample(image, face, 0, y + .5, -1, 0, density, name + " left y=" + y);
            assertSample(image, face, w, y + .5, 1, 0, density, name + " right y=" + y);
        }
        for (int x = (int)Math.ceil(r); x < w - r; x++) {
            assertSample(image, face, x + .5, 0, 0, -1, density, name + " top x=" + x);
            assertSample(image, face, x + .5, h, 0, 1, density, name + " bottom x=" + x);
        }
        if (r > 0) for (int corner = 0; corner < 4; corner++) {
            int steps = Math.max(8, (int)Math.ceil(Math.PI * r * .5));
            double cx = corner == 0 || corner == 3 ? w - r : r;
            double cy = corner < 2 ? h - r : r;
            for (int step = 0; step <= steps; step++) {
                double angle = (corner + (double)step / steps) * Math.PI / 2;
                double dx = Math.cos(angle), dy = Math.sin(angle);
                assertSample(image, face, cx + dx*r, cy + dy*r, dx, dy, density, name + " arc " + corner + ":" + step);
            }
        }
        int top = edge(image, face, w*.5, 0, 0, -1, density);
        int bottom = edge(image, face, w*.5, h, 0, 1, density);
        assertTrue(name + " directional but quiet: " + top + "/" + bottom, top > bottom && top <= 40);
    }

    private static void assertSample(Bitmap image, Bitmap face, double x, double y, double nx, double ny,
                                     float density, String name) {
        int light = edge(image, face, x, y, nx, ny, density);
        assertTrue(name + " luma gain " + light, light >= 5);
    }

    private static int edge(Bitmap image, Bitmap face, double x, double y, double nx, double ny, float density) {
        int light = 0;
        // Search along the normal within the inset contour. On diagonals include half a pixel
        // tangentially for AA coverage; straight edges are still sampled in each exact column/row.
        for (double d = -.25; d <= density * 2 + 1.5; d += .25) {
            int aa = nx == 0 || ny == 0 ? 0 : 1;
            for (int j = -aa; j <= aa; j++) {
                int px = (int)Math.floor(x - nx*d - ny*j*.5), py = (int)Math.floor(y - ny*d + nx*j*.5);
                if (px < 0 || py < 0 || px >= image.getWidth() || py >= image.getHeight()) continue;
                light = Math.max(light, luma(image.getPixel(px, py)) - luma(face.getPixel(px, py)));
            }
        }
        return light;
    }

    private static int luma(int argb) {
        return (((argb >> 16) & 255) + 2 * ((argb >> 8) & 255) + (argb & 255)) / 4;
    }

    private static void add(ViewGroup host, View view, int w, int h) {
        host.addView(view, new ViewGroup.LayoutParams(w, h));
        view.layout(0, 0, w, h);
    }

    private static Bitmap raster(View host) {
        Bitmap image = Bitmap.createBitmap(host.getWidth(), host.getHeight(), Bitmap.Config.ARGB_8888);
        image.eraseColor(0xff181b20);
        host.draw(new Canvas(image));
        return image;
    }
}
