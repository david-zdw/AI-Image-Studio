package studio.imagelab.bridge;

/** Design tokens for the Studio renderer; no upstream runtime or assets. */
final class AcrylicMaterial {
    private AcrylicMaterial() {}

    static final int PANEL = 0, PRIMARY = 1, DOCK = 2, SHEET = 3, BUTTON = 4, THUMB = 5, AMBIENT = 6, SHADOW = 7, CONTACT = 8, COMPACT_CONTACT = 9;
    static final int SHADOW_OUTSET_DP = 32, CONTACT_OUTSET_DP = 8, COMPACT_CONTACT_OUTSET_DP = CONTACT_OUTSET_DP / 2;
    static final float HAIRLINE_DP = .5f, RIM_DP = .8f, RIM_FRACTION = .45f;

    static final int[][] SKY = {{0xebf1fe, 0x1d222c}, {0xe7f3fb, 0x1a232a}, {0xf7f0e7, 0x27211a}};
    static final int[][] FLOOR = {{0xf6f7fc, 0x1b1c23}, {0xf4f8fb, 0x181d22}, {0xf9f7f4, 0x1f1c17}};
    static final int[][] TOP_LIGHT = {{0xabc3fc, 0x51679d}, {0xa2cae5, 0x466e88}, {0xdcbe9d, 0x7f6343}};
    static final int[][] BOUNCE = {{0xd5cbeb, 0x514765}, {0xc7d0ec, 0x444c66}, {0xeac8c1, 0x64443d}};
    private static final int[][] INK = {{0x1e232e, 0xe6e9f0}, {0x1a252c, 0xe4eaef}, {0x28221a, 0xece8e4}};
    private static final int[][] SHADOW_INK = {{0x0b152d, 0}, {0x001928, 0}, {0x201302, 0}};
    private static final int[][] FLOAT = {{0xffffff, 0x292e39}, {0xffffff, 0x253037}, {0xffffff, 0x332d25}};
    private static final int[][] SHEET_TINT = {{0xf6f9fe, 0x232832}, {0xf5fafd, 0x202930}, {0xfbf8f5, 0x2d2720}};
    private static final int[][] PRIMARY_TINT = {{0x4b67b4, 0x97b1f0}, {0x236185, 0x8cb9d7}, {0x8d6636, 0xccac87}};
    private static final int[][] THUMB_TINT = {{0xdee8ff, 0x2e3c5f}, {0xdbeaf5, 0x274152}, {0xf2e6d9, 0x4c3a25}};

    static int variant(String value) {
        if (value == null) return PANEL;
        switch (value) {
            case "primary": return PRIMARY;
            case "dock": return DOCK;
            case "sheet": return SHEET;
            case "button": return BUTTON;
            case "thumb": return THUMB;
            case "ambient": return AMBIENT;
            case "shadow": return SHADOW;
            case "contactShadow": return CONTACT;
            case "compactContactShadow": return COMPACT_CONTACT;
            default: return PANEL;
        }
    }

    static boolean floats(int variant) { return variant == DOCK || variant == SHEET; }
    static boolean usesField(int variant) { return variant == AMBIENT || floats(variant); }
    static int blurDp(int variant) { return variant == SHEET ? 24 : variant == DOCK ? 18 : 0; }
    static float saturation(int variant, boolean dark) { return dark ? 1.2f : variant == SHEET ? 1.4f : 1.3f; }

    static int tint(int variant, int tone, boolean dark) {
        int mode = dark ? 1 : 0;
        switch (variant) {
            case AMBIENT: return alpha(FLOOR[tone][mode], 1);
            case DOCK: return alpha(FLOAT[tone][mode], dark ? .72f : .70f);
            case SHEET: return alpha(SHEET_TINT[tone][mode], dark ? .86f : .82f);
            case THUMB: return alpha(THUMB_TINT[tone][mode], 1);
            case PRIMARY: return alpha(PRIMARY_TINT[tone][mode], 1);
            case BUTTON: return alpha(0xffffff, dark ? .06f : .55f);
            default: return alpha(0xffffff, dark ? .05f : .62f);
        }
    }

    static int hairline(int variant, int tone, boolean dark) {
        float opacity;
        switch (variant) {
            case DOCK: opacity = dark ? .09f : .08f; break;
            case SHEET: opacity = dark ? .08f : .07f; break;
            case BUTTON: opacity = dark ? .08f : .07f; break;
            case PRIMARY: opacity = dark ? .08f : .12f; break;
            case THUMB:
            case PANEL: opacity = dark ? .07f : .06f; break;
            default: opacity = 0;
        }
        return alpha(dark ? 0xffffff : variant == PRIMARY ? INK[tone][0] : SHADOW_INK[tone][0], opacity);
    }

    // Night cards keep a single hairline width; just its illumination varies. Avoid handing off
    // from an .8dp top stripe to a much fainter .5dp edge partway down the rounded shoulder.
    static final int NIGHT_CARD_EDGE_TOP = 0x29ffffff;
    static final int NIGHT_CARD_EDGE_MID = 0x1effffff;
    static final int NIGHT_CARD_EDGE_FLOOR = 0x17ffffff;

    static int rim(int variant, boolean dark) {
        float opacity;
        switch (variant) {
            case DOCK: opacity = dark ? .12f : .85f; break;
            case SHEET: opacity = dark ? .10f : .90f; break;
            case BUTTON: opacity = dark ? .08f : .75f; break;
            case PRIMARY: opacity = dark ? .30f : .37f; break;
            case THUMB:
            case PANEL: opacity = dark ? .06f : .70f; break;
            default: opacity = 0;
        }
        return alpha(0xffffff, opacity);
    }

    // Studio analogue of the upper light, applied only to the filled primary key.
    static int primaryLight(int tone, boolean dark) {
        // Keep white ink legible even at the upper-right peak in the lighter amber tone.
        return alpha(dark ? 0xffffff : TOP_LIGHT[tone][0], dark ? .09f : .06f);
    }

    static int shadow(int tone, boolean dark) { return SHADOW_INK[tone][dark ? 1 : 0]; }
    static int alpha(int rgb, float opacity) { return (Math.round(255 * opacity) << 24) | (rgb & 0xffffff); }
}
