package studio.imagelab.bridge;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.Region;
import android.graphics.Shader;
import android.util.LruCache;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewTreeObserver;

import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.ReactPointerEventsView;
import com.facebook.react.uimanager.ThemedReactContext;

import static studio.imagelab.bridge.AcrylicMaterial.*;

/** Native decorative leaf. Only floating chrome follows the app-local backdrop coordinates. */
final class AcrylicView extends View implements ReactPointerEventsView {
    private static final int MAX_AXIS = 144, SHADOW_STEPS = 12;
    private static final float SOFT_CORNER_REACH = 1.27f;
    // UI-thread only. At most six 144 x 144 ARGB textures, with no references to views or windows.
    private static final LruCache<Long, Bitmap> FIELD = new LruCache<>(6);

    private final ThemedReactContext context;
    private final float density;
    private final Paint sample = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint body = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint outline = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint rim = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint sheen = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shadowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path shape = new Path(), edgeShape = new Path();
    private Path[] shadowShapes;
    private int[] shadowColors;
    private AcrylicContactShadow contactShadow;
    private final Matrix matrix = new Matrix();
    private final int[] location = new int[2], origin = new int[2];
    private final ViewTreeObserver.OnPreDrawListener prepare = this::prepareFrame;
    private ViewTreeObserver observer;
    private BitmapShader fieldShader;
    private long cachedKey = -1;
    private int fieldWidth, fieldHeight, offsetX, offsetY;
    private int variant = PANEL, tone;
    private boolean dark, dirty = true, shadowReady, faceOnly, edgeOnly, lifted;
    private float radiusDp, depth = 1f;

    AcrylicView(ThemedReactContext context) {
        super(context);
        this.context = context;
        density = getResources().getDisplayMetrics().density;
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        setFocusable(false);
        setClickable(false);
        outline.setStyle(Paint.Style.STROKE);
        outline.setStrokeWidth(Math.max(1f, HAIRLINE_DP * density));
        rim.setStyle(Paint.Style.STROKE);
        rim.setStrokeWidth(Math.max(1f, RIM_DP * density));
    }

    void setVariant(String value) {
        int next = variant(value);
        if (variant != next) {
            variant = next;
            bindObserver();
            if (!usesField(next)) clearField();
            redraw();
        }
    }

    void setTone(String value) {
        int next = AcrylicField.tone(value);
        if (tone != next) { tone = next; redraw(); }
    }

    void setDark(boolean value) {
        if (dark != value) { dark = value; redraw(); }
    }

    void setRadius(float value) {
        float next = Float.isNaN(value) || Float.isInfinite(value) ? 0 : Math.max(0, value);
        if (radiusDp != next) { radiusDp = next; redraw(); }
    }

    void setLayer(String layer) {
        boolean face = "face".equals(layer), edge = "edge".equals(layer);
        if (faceOnly != face || edgeOnly != edge) {
            faceOnly = face;
            edgeOnly = edge;
            redraw();
        }
    }

    void setLifted(boolean value) {
        if (lifted != value) { lifted = value; redraw(); }
    }

    void setShadowDepth(float value) {
        float next = Float.isNaN(value) ? 1 : Math.max(0, Math.min(1, value));
        if (depth != next) { depth = next; redraw(); }
    }

    private void redraw() { dirty = true; invalidate(); }

    @Override public PointerEvents getPointerEvents() { return PointerEvents.NONE; }
    @Override public boolean onTouchEvent(MotionEvent ignored) { return false; }

    private void bindObserver() {
        // Ambient has its own local bounds; ordinary cards do not need any per-frame work.
        if (!isAttachedToWindow() || !floats(variant)) {
            if (observer != null && observer.isAlive()) observer.removeOnPreDrawListener(prepare);
            observer = null;
        } else if (observer == null || !observer.isAlive()) {
            observer = getViewTreeObserver();
            observer.addOnPreDrawListener(prepare);
        }
    }

    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); bindObserver(); redraw(); }

    @Override protected void onDetachedFromWindow() {
        if (observer != null && observer.isAlive()) observer.removeOnPreDrawListener(prepare);
        observer = null;
        clearField();
        super.onDetachedFromWindow();
    }

    @Override protected void onSizeChanged(int w, int h, int oldW, int oldH) { dirty = true; }

    private void clearField() {
        cachedKey = -1;
        fieldShader = null;
        sample.setShader(null);
    }

    private boolean prepareFrame() {
        if (getWidth() > 0 && getHeight() > 0 && isShown() && prepareField()) invalidate();
        return true;
    }

    private boolean prepareField() {
        int w = getWidth(), h = getHeight(), x = 0, y = 0;
        if (floats(variant)) {
            // Only geometry is used. There is no draw-to-bitmap, PixelCopy, window/keyboard pixel read,
            // or sampling of any React view. Modal and activity share a public synthetic palette.
            Activity activity = context.getCurrentActivity();
            View decor = activity == null ? null : activity.getWindow().peekDecorView();
            View host = decor == null ? null : decor.findViewById(android.R.id.content);
            if (host == null || host.getWidth() == 0 || host.getHeight() == 0) host = getRootView();
            w = Math.max(1, host.getWidth());
            h = Math.max(1, host.getHeight());
            getLocationOnScreen(location);
            host.getLocationOnScreen(origin);
            x = location[0] - origin[0]; y = location[1] - origin[1];
        }
        if (cachedKey >= 0 && !dirty && w == fieldWidth && h == fieldHeight && x == offsetX && y == offsetY) return false;
        int longer = Math.max(w, h);
        int tw = bucket((float) MAX_AXIS * w / longer), th = bucket((float) MAX_AXIS * h / longer);
        int blur = blurDp(variant);
        int rx = blur == 0 ? 0 : AcrylicField.boxRadius(blur, density * tw / w);
        int ry = blur == 0 ? 0 : AcrylicField.boxRadius(blur, density * th / h);
        long key = (long) (tone * 16 + (dark ? 8 : 0) + variant) << 32
            | (long) tw << 24 | (long) th << 16 | (long) rx << 8 | ry;
        if (key != cachedKey) {
            Bitmap bitmap = FIELD.get(key);
            if (bitmap == null) {
                int[] pixels = AcrylicField.generate(tw, th, tone, dark);
                if (blur != 0) pixels = AcrylicField.diffuse(pixels, tw, th, rx, ry, saturation(variant, dark));
                bitmap = Bitmap.createBitmap(pixels, tw, th, Bitmap.Config.ARGB_8888);
                FIELD.put(key, bitmap);
            }
            fieldShader = new BitmapShader(bitmap, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            sample.setShader(fieldShader);
            cachedKey = key;
        }
        matrix.setScale((float) w / tw, (float) h / th);
        matrix.postTranslate(-x, -y);
        fieldShader.setLocalMatrix(matrix);
        fieldWidth = w; fieldHeight = h; offsetX = x; offsetY = y;
        return true;
    }

    private static int bucket(float px) { return Math.min(MAX_AXIS, Math.max(8, Math.round(px / 8) * 8)); }

    private boolean drawsFace() { return variant != PANEL || !edgeOnly; }
    private boolean drawsEdge() { return variant != PANEL || !faceOnly; }

    private void updateShape(int w, int h) {
        float corner = Math.min(radiusDp * density, Math.min(w, h) * .5f);
        if (variant == SHADOW) { updateShadow(w, h); return; }
        if (variant == CONTACT || variant == COMPACT_CONTACT) {
            if (contactShadow == null) contactShadow = new AcrylicContactShadow();
            contactShadow.update(w, h, density, radiusDp, tone, dark, depth, variant == COMPACT_CONTACT, lifted);
            return;
        }
        // Half-height controls retain true stadium ends. Sheets and card frames get soft corners.
        boolean stadium = variant == DOCK || variant == BUTTON || variant == THUMB
            || corner * SOFT_CORNER_REACH >= Math.min(w, h) * .5f;
        if (drawsFace()) {
            path(shape, 0, 0, w, h, corner, stadium);
            body.setColor(tint(variant, tone, dark));
        }
        if (variant == AMBIENT || !drawsEdge()) return;
        boolean nightCard = variant == PANEL && dark;
        // The entire stroke, including its AA fringe, stays inside a rounded RN host clip.
        float stroke = nightCard ? outline.getStrokeWidth() : rim.getStrokeWidth();
        float inset = Math.min(stroke * .5f + .5f, Math.min(w, h) * .25f);
        path(edgeShape, inset, inset, w - inset, h - inset, Math.max(0, corner - inset), stadium);
        if (nightCard) {
            // One closed path, one AA pass. Light fades smoothly into a nonzero floor on
            // the same hairline rather than falling off a second, wider top-only stripe.
            outline.setColor(0xffffffff);
            outline.setShader(new LinearGradient(0, 0, 0, h,
                new int[]{NIGHT_CARD_EDGE_TOP, NIGHT_CARD_EDGE_MID, NIGHT_CARD_EDGE_FLOOR},
                new float[]{0, .42f, 1}, Shader.TileMode.CLAMP));
        } else {
            outline.setShader(null);
            outline.setColor(hairline(variant, tone, dark));
            int edge = rim(variant, dark);
            rim.setShader(new LinearGradient(0, 0, 0, h * RIM_FRACTION,
                edge, edge & 0x00ffffff, Shader.TileMode.CLAMP));
        }
        if (variant == PRIMARY) {
            int core = primaryLight(tone, dark);
            sheen.setShader(new RadialGradient(w * .78f, 0, Math.max(h * .8f, w * .46f),
                new int[] {core, core & 0x00ffffff}, null, Shader.TileMode.CLAMP));
        } else {
            sheen.setShader(null);
        }
    }

    @Override protected void onDraw(Canvas canvas) {
        int w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;
        if (dirty) {
            if (usesField(variant)) prepareField();
            updateShape(w, h);
            dirty = false;
        }
        if (variant == SHADOW) { drawShadow(canvas); return; }
        if (variant == CONTACT || variant == COMPACT_CONTACT) { contactShadow.draw(canvas); return; }
        if (usesField(variant) && fieldShader != null) canvas.drawPath(shape, sample);
        if (variant != AMBIENT) {
            if (drawsFace()) {
                canvas.drawPath(shape, body);
                if (variant == PRIMARY) canvas.drawPath(shape, sheen);
            }
            if (drawsEdge()) {
                canvas.drawPath(edgeShape, outline);
                if (variant != PANEL || !dark) canvas.drawPath(edgeShape, rim);
            }
        }
    }

    private static void path(Path p, float l, float t, float r, float b, float rad, boolean stadium) {
        p.rewind();
        float halfShortSide = Math.min(r - l, b - t) * .5f;
        float circular = Math.max(0f, Math.min(rad, halfShortSide));
        // A tangent-continuous corner needs a longer transition than a quarter circle.
        // Starting it earlier keeps the curve inside the host's equal-radius round rect.
        float q = circular * SOFT_CORNER_REACH;
        if (circular == 0 || stadium || q >= halfShortSide) {
            p.addRoundRect(l, t, r, b, circular, circular, Path.Direction.CW);
            return;
        }
        p.moveTo(l + q, t);
        p.lineTo(r - q, t); turn(p, r - q, t, q, 0, 0, q);
        p.lineTo(r, b - q); turn(p, r, b - q, 0, q, -q, 0);
        p.lineTo(l + q, b); turn(p, l + q, b, -q, 0, 0, -q);
        p.lineTo(l, t + q); turn(p, l, t + q, 0, -q, q, 0);
        p.close();
    }

    // Two cubic spans: collinear handles at both straight segments give zero entry curvature.
    private static void turn(Path p, float x, float y, float ax, float ay, float bx, float by) {
        p.cubicTo(x + .31f * ax, y + .31f * ay, x + .53f * ax, y + .53f * ay,
            x + .765f * ax + .235f * bx, y + .765f * ay + .235f * by);
        p.cubicTo(x + ax + .47f * bx, y + ay + .47f * by,
            x + ax + .69f * bx, y + ay + .69f * by, x + ax + bx, y + ay + by);
    }

    private void updateShadow(int w, int h) {
        float inset = SHADOW_OUTSET_DP * density;
        shadowReady = depth > 0 && w > 2 * inset && h > 2 * inset;
        if (!shadowReady) return;
        if (shadowShapes == null) {
            shadowShapes = new Path[SHADOW_STEPS];
            shadowColors = new int[SHADOW_STEPS];
            for (int i = 0; i < SHADOW_STEPS; i++) shadowShapes[i] = new Path();
        }
        float r = w - inset, b = h - inset;
        float corner = Math.min(radiusDp * density, Math.min(r - inset, b - inset) * .5f);
        boolean stadium = corner >= Math.min(r - inset, b - inset) * .5f;
        path(shape, inset, inset, r, b, corner, stadium);
        float drop = 8 * density;
        float reach = (SHADOW_OUTSET_DP - 9) * density;
        // Outside-only falloff. Downsampled coverage, not Android's hard elevation outline.
        float previous = 0;
        for (int i = 0; i < SHADOW_STEPS; i++) {
            float u = (float) (i + 1) / SHADOW_STEPS;
            float spread = reach * (1 - u);
            float progress = u * u * u;
            float ambient = (dark ? .23f : .054f) * depth * progress;
            float opacity = (ambient - previous) / (1 - previous);
            shadowColors[i] = alpha(shadow(tone, dark), opacity);
            previous = ambient;
            float offset = drop * progress;
            path(shadowShapes[i], inset - spread, inset - spread + offset, r + spread, b + spread + offset,
                corner + spread, stadium);
        }
    }

    @SuppressWarnings("deprecation") // clipOutPath is API 26; min supported Android is API 24.
    private void drawShadow(Canvas canvas) {
        if (!shadowReady) return;
        int save = canvas.save();
        canvas.clipPath(shape, Region.Op.DIFFERENCE);
        for (int i = 0; i < SHADOW_STEPS; i++) {
            shadowPaint.setColor(shadowColors[i]);
            canvas.drawPath(shadowShapes[i], shadowPaint);
        }
        canvas.restoreToCount(save);
    }
}
