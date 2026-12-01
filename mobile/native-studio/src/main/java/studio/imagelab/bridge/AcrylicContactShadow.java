package studio.imagelab.bridge;

import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.Shader;

import static studio.imagelab.bridge.AcrylicMaterial.*;

/** Close-range round-rect SDF, split into four linear edges and four radial corners. */
final class AcrylicContactShadow {
    private static final float UNDERLAP_DP = 1f, REACH_DP = 7f;
    private static final int SAMPLES = 17;

    // The gradients do the antialiasing. Hard, disjoint tile rectangles avoid AA seams
    // where two parts of the same alpha field meet. No elevation, canvas clip, or blur mask.
    private final Paint paint = new Paint();
    private final Shader[] shaders = new Shader[8];
    private final float[][] bounds = new float[8][4];
    private boolean ready;

    void update(int width, int height, float density, float radiusDp, int tone, boolean dark, float depth,
                boolean compact, boolean lifted) {
        float spreadPx = density * (compact ? .5f : 1f);
        boolean raised = compact && lifted;
        // Direct the same short penumbra downward. The end of the fade remains 3.5dp
        // from the real face at the bottom, closer on the other sides; no wider halo.
        float drop = raised ? density : 0;
        float l = (compact ? COMPACT_CONTACT_OUTSET_DP : CONTACT_OUTSET_DP) * density;
        float t = l + drop, r = width - l, b = height - l + drop;
        ready = depth > 0 && r > l && b > t;
        if (!ready) return;
        float radius = Math.min(radiusDp * density, Math.min(r - l, b - t) * .5f);
        float x1 = l + radius, x2 = r - radius, y1 = t + radius, y2 = b - radius;
        float under = Math.min(UNDERLAP_DP * spreadPx + drop, radius), reach = REACH_DP * spreadPx - drop;
        float opacity = (raised ? (dark ? .40f : .20f) : (dark ? .24f : .085f)) * depth;
        int ink = shadow(tone, dark);
        int[] colors = new int[SAMPLES];
        int prefix = radius > under ? 2 : 0;
        float[] radialStops = new float[SAMPLES + prefix];
        int[] radialColors = new int[SAMPLES + prefix];
        float inner = radius - under, outer = radius + reach;
        if (prefix != 0) {
            // Keep only a thin AA underlap behind the opaque face, not a dark filled corner.
            radialColors[0] = radialColors[1] = alpha(ink, 0);
            radialStops[1] = Math.max(0, (inner - under) / outer);
        }
        for (int i = 0; i < SAMPLES; i++) {
            float u = (float)i / (SAMPLES - 1);
            float falloff = (1 - u) * (1 - u) * (1 + 2 * u);
            colors[i] = radialColors[i + prefix] = alpha(ink, opacity * falloff);
            radialStops[i + prefix] = (inner + u * (outer - inner)) / outer;
        }
        radialStops[radialStops.length - 1] = 1;
        tile(0, x1, t - reach, x2, t + under,
            new LinearGradient(0, t + under, 0, t - reach, colors, null, Shader.TileMode.CLAMP));
        tile(1, x1, b - under, x2, b + reach,
            new LinearGradient(0, b - under, 0, b + reach, colors, null, Shader.TileMode.CLAMP));
        tile(2, l - reach, y1, l + under, y2,
            new LinearGradient(l + under, 0, l - reach, 0, colors, null, Shader.TileMode.CLAMP));
        tile(3, r - under, y1, r + reach, y2,
            new LinearGradient(r - under, 0, r + reach, 0, colors, null, Shader.TileMode.CLAMP));
        corner(4, x1, y1, l - reach, t - reach, x1, y1, outer, radialColors, radialStops);
        corner(5, x2, y1, x2, t - reach, r + reach, y1, outer, radialColors, radialStops);
        corner(6, x2, y2, x2, y2, r + reach, b + reach, outer, radialColors, radialStops);
        corner(7, x1, y2, l - reach, y2, x1, b + reach, outer, radialColors, radialStops);
    }

    private void corner(int i, float x, float y, float l, float t, float r, float b, float radius,
                        int[] colors, float[] stops) {
        tile(i, l, t, r, b, new RadialGradient(x, y, radius, colors, stops, Shader.TileMode.CLAMP));
    }

    private void tile(int i, float l, float t, float r, float b, Shader shader) {
        float[] rect = bounds[i];
        rect[0] = l; rect[1] = t; rect[2] = r; rect[3] = b;
        shaders[i] = shader;
    }

    void draw(Canvas canvas) {
        if (!ready) return;
        for (int i = 0; i < shaders.length; i++) {
            float[] rect = bounds[i];
            if (rect[0] >= rect[2] || rect[1] >= rect[3]) continue; // straight lengths of a circle are zero
            paint.setShader(shaders[i]);
            canvas.drawRect(rect[0], rect[1], rect[2], rect[3], paint);
        }
    }
}
