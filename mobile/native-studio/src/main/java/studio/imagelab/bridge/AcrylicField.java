package studio.imagelab.bridge;

/** Offline source and filters. The source is entirely procedural, not window pixels. */
final class AcrylicField {
    private AcrylicField() {}

    static int tone(String value) {
        if ("daiqing".equals(value) || "slate".equals(value)) return 1;
        if ("amber".equals(value) || "sand".equals(value)) return 2;
        return 0;
    }

    static int[] generate(int width, int height, int tone, boolean dark) {
        int mode = dark ? 1 : 0;
        int sky = AcrylicMaterial.SKY[tone][mode], floor = AcrylicMaterial.FLOOR[tone][mode];
        int upper = AcrylicMaterial.TOP_LIGHT[tone][mode], bounce = AcrylicMaterial.BOUNCE[tone][mode];
        double longSide = Math.max(width, height);
        int[] pixels = new int[width * height];
        for (int y = 0; y < height; y++) {
            double py = y + .5;
            int base = mix(sky, floor, py / height);
            for (int x = 0; x < width; x++) {
                double px = x + .5;
                double key = Math.max(0, 1 - Math.hypot(px - .92 * width, py) / (.62 * longSide));
                double fill = Math.max(0, 1 - Math.hypot(px, height - py) / (.55 * longSide));
                int lit = mix(base, upper, key * (dark ? .28 : .42));
                pixels[y * width + x] = mix(lit, bounce, fill * (dark ? .24 : .38));
            }
        }
        return pixels;
    }

    static int boxRadius(int blurDp, float texelsPerDp) {
        // Three passes of radius r have summed variance r(r+1).
        double sigma = blurDp * texelsPerDp;
        return Math.max(1, (int) Math.round((Math.sqrt(1 + 4 * sigma * sigma) - 1) / 2));
    }

    static int[] diffuse(int[] source, int width, int height, int radiusX, int radiusY, float saturation) {
        int[] row = new int[source.length], result = new int[source.length];
        int[] input = source;
        for (int pass = 0; pass < 3; pass++) {
            box(input, row, width, height, 1, width, radiusX);
            box(row, result, height, width, width, 1, radiusY);
            input = result;
        }
        if (saturation != 1) {
            for (int i = 0; i < result.length; i++) {
                int c = result[i];
                int r = (c >>> 16) & 255, g = (c >>> 8) & 255, b = c & 255;
                float luma = .213f * r + .715f * g + .072f * b;
                result[i] = rgb(channel(luma + (r - luma) * saturation),
                    channel(luma + (g - luma) * saturation), channel(luma + (b - luma) * saturation));
            }
        }
        return result;
    }

    private static void box(int[] input, int[] out, int length, int lanes, int step, int stride, int radius) {
        int count = 2 * radius + 1;
        for (int lane = 0; lane < lanes; lane++) {
            int start = lane * stride, r = 0, g = 0, b = 0;
            for (int k = -radius; k <= radius; k++) {
                int c = input[start + Math.max(0, Math.min(length - 1, k)) * step];
                r += (c >>> 16) & 255; g += (c >>> 8) & 255; b += c & 255;
            }
            for (int i = 0; i < length; i++) {
                out[start + i * step] = rgb((r + count / 2) / count, (g + count / 2) / count, (b + count / 2) / count);
                int drop = input[start + Math.max(0, i - radius) * step];
                int add = input[start + Math.min(length - 1, i + radius + 1) * step];
                r += ((add >>> 16) & 255) - ((drop >>> 16) & 255);
                g += ((add >>> 8) & 255) - ((drop >>> 8) & 255);
                b += (add & 255) - (drop & 255);
            }
        }
    }

    private static int mix(int a, int b, double amount) {
        return rgb(lerp(a >>> 16, b >>> 16, amount), lerp(a >>> 8, b >>> 8, amount), lerp(a, b, amount));
    }

    private static int lerp(int a, int b, double amount) {
        return (int) Math.round((a & 255) * (1 - amount) + (b & 255) * amount);
    }

    private static int channel(float c) { return Math.max(0, Math.min(255, Math.round(c))); }
    private static int rgb(int r, int g, int b) { return 0xff000000 | (r << 16) | (g << 8) | b; }
}
