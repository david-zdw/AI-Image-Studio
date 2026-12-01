package studio.imagelab.bridge;

import java.util.Arrays;
import org.junit.Test;

import static org.junit.Assert.*;
import static studio.imagelab.bridge.AcrylicMaterial.*;

public final class AcrylicFieldTest {
    @Test public void officialMistBackdropAnchorsKeepBothLocalLightsAndNeutralMiddle() {
        int w = 100, h = 200;
        for (boolean dark : new boolean[]{false, true}) {
            int[] raw = AcrylicField.generate(w, h, 0, dark);
            int sky = dark ? 0x1d222c : 0xebf1fe, floor = dark ? 0x1b1c23 : 0xf6f7fc;
            int top = dark ? 0x51679d : 0xabc3fc, bounce = dark ? 0x514765 : 0xd5cbeb;
            for (int[] p : new int[][]{{91,0}, {0,199}, {92,123}, {0,89}, {50,100}, {99,180}}) {
                double px = p[0] + .5, py = p[1] + .5;
                int baseline = mix(sky, floor, py / h);
                double key = Math.max(0, 1 - Math.hypot(px - .92 * w, py) / (.62 * h));
                double fill = Math.max(0, 1 - Math.hypot(px, h - py) / (.55 * h));
                assertEquals(mix(mix(baseline, top, key * (dark ? .28 : .42)), bounce, fill * (dark ? .24 : .38)),
                    raw[p[1] * w + p[0]]);
            }
            assertNotEquals(raw[0], raw[91]);
            assertNotEquals(raw[(h - 1) * w], raw[w * h - 1]);
            assertArrayEquals(raw, AcrylicField.generate(w, h, 0, dark));
        }
    }

    @Test public void allToneKeysHaveDistinctProceduralPalettesAndCompatibleLegacyAliases() {
        assertEquals(0, AcrylicField.tone(null));
        assertEquals(0, AcrylicField.tone("unknown"));
        assertEquals(1, AcrylicField.tone("daiqing"));
        assertEquals(1, AcrylicField.tone("slate"));
        assertEquals(2, AcrylicField.tone("amber"));
        assertEquals(2, AcrylicField.tone("sand"));
        int[] swatches = new int[6];
        for (int tone = 0; tone < 3; tone++) for (int mode = 0; mode < 2; mode++) {
            int[] raw = AcrylicField.generate(64, 144, tone, mode == 1);
            swatches[tone * 2 + mode] = raw[60];
            assertEquals(255, swatches[tone * 2 + mode] >>> 24);
            assertTrue(Arrays.stream(raw).distinct().count() > 50);
        }
        assertEquals(6, Arrays.stream(swatches).distinct().count());
    }

    @Test public void mistRecipesKeepTheGoTierAlphasAndWidthsWithoutTintingTheEntireScene() {
        assertEquals(0x9effffff, tint(PANEL,0,false));
        assertEquals(0x0dffffff, tint(PANEL,0,true));
        assertEquals(0x8cffffff, tint(BUTTON,0,false));
        assertEquals(0x0fffffff, tint(BUTTON,0,true));
        assertEquals(0xb3ffffff, tint(DOCK,0,false));
        assertEquals(0xb8292e39, tint(DOCK,0,true));
        assertEquals(0xd1f6f9fe, tint(SHEET,0,false));
        assertEquals(0xdb232832, tint(SHEET,0,true));
        assertEquals(0x140b152d, hairline(DOCK,0,false));
        assertEquals(0x17ffffff, hairline(DOCK,0,true));
        assertEquals(0xe6ffffff, rim(SHEET,false));
        assertEquals(0x1affffff, rim(SHEET,true));
        assertEquals(.5f, HAIRLINE_DP, 0);
        assertEquals(.8f, RIM_DP, 0);
        assertEquals(.45f, RIM_FRACTION, 0);
        for (int tier = PANEL; tier <= SHADOW; tier++) {
            assertEquals(tier == AMBIENT || tier == DOCK || tier == SHEET, usesField(tier));
        }
        assertEquals(24, blurDp(SHEET));
        assertEquals(18, blurDp(DOCK));
        assertEquals(1.4f, saturation(SHEET,false), 0);
        assertEquals(1.3f, saturation(DOCK,false), 0);
        assertEquals(1.2f, saturation(DOCK,true), 0);
    }

    @Test public void filterSpreadsLightAndSheetSoftensMoreThanDock() {
        int side = 39, at = side * 19 + 19;
        int[] source = new int[side * side];
        Arrays.fill(source, 0xff000000);
        source[at] = 0xffffffff;
        int dock = AcrylicField.boxRadius(blurDp(DOCK), .20f);
        int sheet = AcrylicField.boxRadius(blurDp(SHEET), .20f);
        assertTrue(sheet > dock);
        int[] a = AcrylicField.diffuse(source, side, side, dock, dock, 1);
        int[] b = AcrylicField.diffuse(source, side, side, sheet, sheet, 1);
        assertEquals(0xffffffff, source[at]);
        assertEquals(0xff000000, source[at + 1]);
        assertEquals(0xff000000, b[0]);
        assertEquals(a[at + 1], a[at - 1]);
        assertEquals(a[at + side], a[at - side]);
        assertTrue((a[at] & 255) > (b[at] & 255));
        assertTrue((b[at + 1] & 255) > 0);
        Arrays.fill(source, 0xffa7c9bd);
        assertArrayEquals(source, AcrylicField.diffuse(source, side, side, dock, dock, 1));
        int saturated = AcrylicField.diffuse(source, side, side, dock, dock, 1.3f)[0];
        assertTrue(channel(saturated,8) - channel(saturated,16) > 0xc9 - 0xa7);
    }

    @Test public void primaryAndFloatingLayersKeepTextReadableInBothModes() {
        int[][] primaryInk = {{0xffffff,0x121c34}, {0xffffff,0x0d1f2b}, {0xffffff,0x271a0c}};
        int[][] text = {{0x1e232e,0xe6e9f0}, {0x1a252c,0xe4eaef}, {0x28221a,0xece8e4}};
        for (int tone = 0; tone < 3; tone++) for (int mode = 0; mode < 2; mode++) {
            boolean dark = mode == 1;
            int base = tint(PRIMARY,tone,dark);
            int lit = over(primaryLight(tone,dark),base);
            assertTrue(luminance(lit) > luminance(base));
            assertTrue(contrast(primaryInk[tone][mode],base) >= 4.5);
            double ratio = contrast(primaryInk[tone][mode],lit);
            assertTrue("primary tone=" + tone + " dark=" + dark + " contrast=" + ratio, ratio >= 4.5);
            int[] raw = AcrylicField.generate(64,144,tone,dark);
            for (int tier : new int[]{DOCK,SHEET}) {
                int[] field = AcrylicField.diffuse(raw,64,144,3,3,saturation(tier,dark));
                int paint = tint(tier,tone,dark);
                for (int bg : field) assertTrue(contrast(text[tone][mode],over(paint,bg)) >= 4.5);
            }
        }
    }

    @Test public void filterClampsAtShortEdgesAndNeverWrapsBetweenRows() {
        // Explicit three-pass result with radius larger than the one nontrivial dimension.
        // A black pad, wrap, or wrong transposed stride yields different end pixels.
        int[] strip = {0xff000000, 0xff646464, 0xffc8c8c8};
        int[] expected = {0xff5e5e5e, 0xff646464, 0xff6a6a6a};
        assertArrayEquals(expected, AcrylicField.diffuse(strip,3,1,2,5,1));
        assertArrayEquals(expected, AcrylicField.diffuse(strip,1,3,5,2,1));
        assertArrayEquals(strip, AcrylicField.diffuse(strip,1,3,5,0,1));
        assertArrayEquals(strip, AcrylicField.diffuse(strip,3,1,0,5,1));
    }

    @Test public void strongerChromeFilterSoftensMidFrequencyButPreservesBroadLight() {
        int w = 64, h = 144;
        int[] broad = new int[w * h], mid = new int[w * h];
        for (int y = 0; y < h; y++) {
            int low = (int) Math.round(160 + 48 * Math.cos((y - 72) * Math.PI / 72));
            int medium = (int) Math.round(160 + 48 * Math.cos((y - 72) * Math.PI / 18));
            Arrays.fill(broad,y*w,(y+1)*w,0xff000000 | low * 0x10101);
            Arrays.fill(mid,y*w,(y+1)*w,0xff000000 | medium * 0x10101);
        }
        int dock = AcrylicField.boxRadius(blurDp(DOCK),.25f);
        int sheet = AcrylicField.boxRadius(blurDp(SHEET),.25f);
        int[] dockMid = AcrylicField.diffuse(mid,w,h,dock,dock,1);
        int[] sheetMid = AcrylicField.diffuse(mid,w,h,sheet,sheet,1);
        int[] sheetBroad = AcrylicField.diffuse(broad,w,h,sheet,sheet,1);
        int dockSpan = channel(dockMid[72*w],8) - channel(dockMid[54*w],8);
        int sheetSpan = channel(sheetMid[72*w],8) - channel(sheetMid[54*w],8);
        int broadSpan = channel(sheetBroad[72*w],8) - channel(sheetBroad[0],8);
        assertTrue("sheet should be softer without flattening: " + sheetSpan + " / " + dockSpan,
            sheetSpan >= 35 && sheetSpan < dockSpan && dockSpan < 96);
        assertTrue("broad light remains visible: " + broadSpan,broadSpan >= 85);
    }

    @Test public void selectedContainerHasItsOwnReadableInkRatherThanPrimaryInk() {
        int[][] onSoft = {{0x213262,0xd8e1f6}, {0x123950,0xd5e3ed}, {0x483011,0xeadfd3}};
        for (int tone=0; tone<3; tone++) for (int mode=0; mode<2; mode++) {
            boolean dark=mode==1;
            int thumb=tint(THUMB,tone,dark);
            assertEquals(255,thumb >>> 24);
            assertTrue("thumb must remain a separate role from the primary action",
                Math.abs(luminance(thumb)-luminance(tint(PRIMARY,tone,dark))) > .2);
            assertTrue("selected label contrast tone="+tone+" dark="+dark,
                contrast(onSoft[tone][mode],thumb) >= 4.5);
        }
    }

    private static int over(int fg, int bg) { return mix(bg,fg,(fg >>> 24) / 255.0); }
    private static int mix(int a,int b,double t) {
        int argb = 0xff000000;
        for (int shift : new int[]{0,8,16}) {
            int n = channel(a,shift), m = channel(b,shift);
            argb |= (int) Math.round((1-t)*n + t*m) << shift;
        }
        return argb;
    }
    private static int channel(int c,int shift) { return (c >>> shift) & 255; }
    private static double luminance(int c) {
        return .2126 * linear(channel(c,16)) + .7152 * linear(channel(c,8)) + .0722 * linear(channel(c,0));
    }
    private static double linear(int c) {
        double u = c / 255.0;
        return u <= .04045 ? u / 12.92 : Math.pow((u+.055)/1.055,2.4);
    }
    private static double contrast(int a,int b) {
        double x = luminance(a), y = luminance(b);
        return (Math.max(x,y) + .05) / (Math.min(x,y) + .05);
    }
}
