package studio.imagelab.bridge;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.util.LruCache;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import com.facebook.react.bridge.BridgeReactContext;
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsForTests;
import com.facebook.react.uimanager.DisplayMetricsHolder;
import com.facebook.react.uimanager.LengthPercentage;
import com.facebook.react.uimanager.LengthPercentageType;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.style.BorderRadiusProp;
import com.facebook.react.uimanager.style.LogicalEdge;
import com.facebook.react.views.view.ReactViewGroup;
import java.lang.reflect.Field;
import java.util.HashSet;
import java.util.Set;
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
public final class AcrylicViewTest {
    @Test public void onlyFloatingSurfacesObserveAndOffsetWithoutRebuildingTheShader() throws Exception {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            FrameLayout host = new FrameLayout(activity);
            activity.setContentView(host);
            AcrylicView view = add(host, 120, 80);
            host.layout(0,0,320,480);
            view.layout(0,0,120,80);
            for (String kind : new String[]{"panel","primary","thumb","button","shadow","invalid"}) {
                view.setVariant(kind);
                raster(view);
                assertNull(kind, state(view,"observer"));
                assertNull(kind, state(view,"fieldShader"));
            }
            view.setVariant("ambient");
            raster(view);
            assertNotNull(state(view,"fieldShader"));
            assertNull(state(view,"observer"));
            view.setVariant("dock");
            raster(view);
            Object shader = state(view,"fieldShader");
            assertNotNull(shader);
            assertNotNull(state(view,"observer"));
            long dockKey = (Long) state(view,"cachedKey");
            int originalOffset = (Integer) state(view,"offsetX");
            view.offsetLeftAndRight(28);
            host.getViewTreeObserver().dispatchOnPreDraw();
            assertEquals(originalOffset+28,state(view,"offsetX"));
            assertSame(shader,state(view,"fieldShader"));
            assertEquals(dockKey,state(view,"cachedKey"));
            view.setVariant("sheet");
            raster(view);
            assertNotEquals(dockKey,state(view,"cachedKey"));
            assertNotSame(shader,state(view,"fieldShader"));
            host.removeView(view);
            assertNull(state(view,"observer"));
            assertNull(state(view,"fieldShader"));
        }
    }

    @Test public void bitmapCacheReusesEqualTexturesAndBoundsStorageAcrossAppearances() throws Exception {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            FrameLayout host = new FrameLayout(activity);
            activity.setContentView(host);
            AcrylicView one = add(host,160,320), two = add(host,160,320);
            host.layout(0,0,160,320);
            one.layout(0,0,160,320);
            two.layout(0,0,160,320);
            LruCache<?,?> cache = (LruCache<?,?>) state(one,"FIELD");
            cache.evictAll();
            one.setVariant("ambient");
            two.setVariant("ambient");
            raster(one);
            long key = (Long) state(one,"cachedKey");
            Object bitmap = cache.snapshot().get(key);
            assertNotNull(bitmap);
            raster(two);
            assertEquals(key,state(two,"cachedKey"));
            assertSame(bitmap,cache.snapshot().get(key));
            assertNotSame(state(one,"fieldShader"),state(two,"fieldShader")); // each owns its position
            assertEquals(1,cache.size());
            // The adjacent width stays in the same bucket but invalidates the matrix's physical size.
            two.layout(0,0,161,320);
            raster(two);
            assertEquals(key,state(two,"cachedKey"));
            assertEquals(161,state(two,"fieldWidth"));
            assertEquals(1,cache.size());
            // Tilt the aspect ratio and switch modes: prevent accidental collisions or unbounded bitmaps.
            Set<Object> appearanceKeys = new HashSet<>();
            for (String tone : new String[]{"mist","slate","sand"}) for (boolean dark : new boolean[]{false,true}) {
                one.setTone(tone);
                one.setDark(dark);
                one.layout(0,0,288,160);
                raster(one);
                assertTrue(appearanceKeys.add(state(one,"cachedKey")));
            }
            assertEquals(6,cache.size());
            assertFalse(cache.snapshot().containsKey(key));
            for (Object entry : cache.snapshot().values()) {
                Bitmap cached = (Bitmap) entry;
                assertTrue(cached.getWidth()<=144 && cached.getHeight()<=144);
            }
        }
    }

    @Test public void roundedFacesKeepClearCornersAndShadowPaintsOnlyOutside() {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            FrameLayout host = new FrameLayout(activity);
            activity.setContentView(host);
            AcrylicView view = add(host,160,120);
            view.layout(0,0,160,120);
            view.setRadius(20);
            view.setVariant("panel");
            for (boolean dark : new boolean[]{false,true}) {
                view.setDark(dark);
                Bitmap panel = raster(view);
                assertEquals(0,opacity(panel,0,0));
                assertEquals(dark?13:158,opacity(panel,80,60));
                int inset = dark ? 1 : 0;
                assertTrue(opacity(panel,80,inset)>opacity(panel,80,119-inset));
                panel.recycle();
            }
            view.setVariant("shadow");
            Bitmap dark = raster(view);
            assertEquals(0,opacity(dark,80,60));
            assertEquals(0,opacity(dark,0,0));
            int darkShadow = opacity(dark,80,94);
            assertTrue(darkShadow>0 && darkShadow<70);
            view.setDark(false);
            Bitmap light = raster(view);
            assertEquals(0,opacity(light,80,60));
            assertTrue(opacity(light,80,94)>0 && opacity(light,80,94)<darkShadow);
            view.setShadowDepth(0);
            Bitmap empty = raster(view);
            assertEquals(0,opacity(empty,80,94));
        }
    }

    @Test @Config(qualifiers = "mdpi") public void nightEdgesAtMdpi() throws Exception { verifyNightEdges(1); }
    @Test @Config(qualifiers = "hdpi") public void nightEdgesAtHdpi() throws Exception { verifyNightEdges(1.5f); }
    @Test @Config(qualifiers = "xxhdpi") public void nightEdgesAtXxhdpi() throws Exception { verifyNightEdges(3); }

    private static void verifyNightEdges(float expectedDensity) throws ReflectiveOperationException {
        try (var controller = Robolectric.buildActivity(Activity.class).setup()) {
            Activity activity = controller.get();
            ReactNativeFeatureFlagsForTests.INSTANCE.setUp();
            DisplayMetricsHolder.initDisplayMetrics(activity);
            float density = activity.getResources().getDisplayMetrics().density;
            assertEquals(expectedDensity, density, 0.01f);
            String[] tones = {"mist", "slate", "sand"};
            String[] variants = {"panel", "panel", "panel", "button", "dock", "sheet", "primary", "thumb"};
            int[] radii = {14, 20, 28, 999, 999, 24, 999, 999};
            int[] heights = {96, 96, 96, 38, 48, 120, 44, 44};
            for (int i = 0; i < variants.length; i++) {
                int w = Math.round(152 * density), h = Math.round(heights[i] * density);
                float r = Math.min(radii[i] * density, h * .5f);
                var react = new BridgeReactContext(activity.getApplication());
                var context = new ThemedReactContext(react, activity, null, 1);
                var host = new ReactViewGroup(context);
                host.setBorderRadius(BorderRadiusProp.BORDER_RADIUS, new LengthPercentage(radii[i], LengthPercentageType.POINT));
                var view = new AcrylicView(context);
                host.addView(view, new ViewGroup.LayoutParams(w, h));
                host.layout(0, 0, w, h);
                view.layout(0, 0, w, h);
                view.setVariant(variants[i]);
                view.setRadius(radii[i]);
                view.setDark(true);
                for (String tone : tones) {
                    view.setTone(tone);
                    // Pixel subtraction from the very same draw with edge paints disabled
                    // isolates the ring even on opaque primary, radial sheen and floating fills.
                    Bitmap raw = raster(host, false), clip = raster(host, true);
                    android.graphics.Paint outline = (android.graphics.Paint) state(view, "outline");
                    android.graphics.Paint rim = (android.graphics.Paint) state(view, "rim");
                    int hairAlpha = outline.getAlpha(), rimAlpha = rim.getAlpha();
                    outline.setAlpha(0);
                    rim.setAlpha(0);
                    Bitmap rawFace = raster(host, false), clipFace = raster(host, true);
                    outline.setAlpha(hairAlpha);
                    rim.setAlpha(rimAlpha);
                    String name = variants[i] + "/" + radii[i] + "/" + tone + "/" + density;
                    int minLevel = variants[i].equals("primary") ? 2 : 3; // identical 8% line over a brighter fill
                    assertEdgeLoop(raw, rawFace, r, density, minLevel, name + "/raw");
                    assertEdgeLoop(clip, clipFace, r, density, minLevel, name + "/RN-clip");
                    if (variants[i].equals("panel")) {
                        int top = edgeLevel(clip, clipFace, w * .5, 0, 0, -1, density);
                        int bottom = edgeLevel(clip, clipFace, w * .5, h, 0, 1, density);
                        assertTrue(name + " top light fades over a quiet continuous hairline", top > bottom);
                    }
                    raw.recycle(); clip.recycle(); rawFace.recycle(); clipFace.recycle();
                }
                host.removeView(view);
                verifyFallbackEdge(host, context, w, h, radii[i], r, density, variants[i]);
            }
        }
    }

    private static void verifyFallbackEdge(ReactViewGroup host, ThemedReactContext context, int w, int h,
                                           int radiusDp, float radius, float density, String variant) {
        // Same uniform ReactView border geometry as the JSX fallback (acrylic.test.mjs).
        ReactViewGroup ring = new ReactViewGroup(context);
        host.addView(ring, new ViewGroup.LayoutParams(w - 2, h - 2));
        ring.layout(1, 1, w - 1, h - 1);
        ring.setBorderRadius(BorderRadiusProp.BORDER_RADIUS,
            new LengthPercentage(radiusDp - 1f / density, LengthPercentageType.POINT));
        ring.setBorderWidth(LogicalEdge.ALL.ordinal(), Math.max(1, .5f * density));
        int color = variant.equals("panel") ? AcrylicMaterial.NIGHT_CARD_EDGE_MID
            : AcrylicMaterial.hairline(AcrylicMaterial.variant(variant), 0, true);
        ring.setBorderColor(LogicalEdge.ALL.ordinal(), color);
        Bitmap raw = raster(host, false), clip = raster(host, true);
        ring.setBorderColor(LogicalEdge.ALL.ordinal(), 0);
        Bitmap face = raster(host, false);
        assertEdgeLoop(raw, face, radius, density, 3, variant + "/fallback");
        assertEdgeLoop(clip, face, radius, density, 3, variant + "/fallback/RN-clip");
        raw.recycle(); clip.recycle(); face.recycle();
    }

    private static Bitmap raster(ReactViewGroup host, boolean clipped) {
        host.setOverflow(clipped ? "hidden" : "visible");
        Bitmap image = Bitmap.createBitmap(host.getWidth(), host.getHeight(), Bitmap.Config.ARGB_8888);
        image.eraseColor(0xff181b20);
        host.draw(new Canvas(image));
        return image;
    }

    private static void assertEdgeLoop(Bitmap image, Bitmap face, float radius, float density, int minLevel, String name) {
        int w = image.getWidth(), h = image.getHeight();
        int steps = Math.max(8, (int) (Math.PI * radius / 2));
        for (int i = 0; i < 4; i++) {
            // Walking tangents as well as the diagonal catches intermittent aliases in the curve.
            double cx = i == 0 || i == 3 ? w - radius : radius;
            double cy = i < 2 ? h - radius : radius;
            for (int j = 0; j <= steps; j++) {
                double angle = (i + (double) j / steps) * Math.PI / 2;
                assertEdgeSample(image, face, cx + radius * Math.cos(angle), cy + radius * Math.sin(angle),
                    Math.cos(angle), Math.sin(angle), density, minLevel, name + " arc " + i + " @ " + j + "/" + steps);
            }
        }
        for (int j = 1; j <= 9; j++) {
            double x = radius + (w - 2 * radius) * j / 10;
            double y = radius + (h - 2 * radius) * j / 10;
            assertEdgeSample(image, face, x, 0, 0, -1, density, minLevel, name + " top");
            assertEdgeSample(image, face, x, h, 0, 1, density, minLevel, name + " bottom");
            assertEdgeSample(image, face, 0, y, -1, 0, density, minLevel, name + " left");
            assertEdgeSample(image, face, w, y, 1, 0, density, minLevel, name + " right");
        }
    }

    private static void assertEdgeSample(Bitmap image, Bitmap face, double x, double y, double nx, double ny, float density, int minLevel, String name) {
        int brightest = edgeLevel(image, face, x, y, nx, ny, density);
        assertTrue(name + " edge=" + brightest, brightest >= minLevel);
    }

    private static int edgeLevel(Bitmap image, Bitmap face, double x, double y, double nx, double ny, float density) {
        int brightest = 0;
        for (double d = -1; d <= density * 3 + 1; d += .25) {
            for (int j = -1; j <= 1; j++) {
                double px = x - nx * d - ny * j * .45, py = y - ny * d + nx * j * .45;
                brightest = Math.max(brightest, level(image, px, py) - level(face, px, py));
            }
        }
        return brightest;
    }

    private static int level(Bitmap image, double x, double y) {
        int ix = Math.min(image.getWidth() - 1, Math.max(0, (int) Math.floor(x)));
        int iy = Math.min(image.getHeight() - 1, Math.max(0, (int) Math.floor(y)));
        int c = image.getPixel(ix, iy);
        return (((c >> 16) & 255) + ((c >> 8) & 255) * 2 + (c & 255)) / 4;
    }

    private static AcrylicView add(FrameLayout host, int width, int height) {
        Activity activity = (Activity) host.getContext();
        BridgeReactContext react = new BridgeReactContext(activity.getApplication());
        AcrylicView view = new AcrylicView(new ThemedReactContext(react,activity,null,1));
        host.addView(view,new ViewGroup.LayoutParams(width,height));
        return view;
    }

    private static Object state(AcrylicView view,String name) throws ReflectiveOperationException {
        Field field = AcrylicView.class.getDeclaredField(name);
        field.setAccessible(true);
        return field.get(view);
    }

    private static Bitmap raster(AcrylicView view) {
        Bitmap image = Bitmap.createBitmap(view.getWidth(),view.getHeight(),Bitmap.Config.ARGB_8888);
        view.onDraw(new Canvas(image));
        return image;
    }

    private static int opacity(Bitmap image,int x,int y) { return image.getPixel(x,y) >>> 24; }
}
