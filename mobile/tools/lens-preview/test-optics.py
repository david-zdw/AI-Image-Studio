"""Check the shipped JPEGs (Python 3 + NumPy + Pillow)."""
from pathlib import Path
import unittest
import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parents[2] / 'src/assets/lens-preview'
FOCALS = (14, 18, 24, 35, 40, 50, 65, 85, 100, 135, 200)
DEPTHS = ('open', 'soft', 'middle', 'deep', 'closed')


def frame(mm, depth):
    with Image.open(ASSETS / f'window_{mm}_{depth}.jpg') as image:
        return np.asarray(image, dtype=np.float32)


def focus_detail(img):
    lum = img @ [.2126, .7152, .0722]
    return np.square(np.diff(lum, axis=0)).mean() + np.square(np.diff(lum, axis=1)).mean()


class BakedOptics(unittest.TestCase):
    def test_packaging(self):
        files = list(ASSETS.glob('window_*.jpg'))
        self.assertEqual(len(files), 55)
        self.assertLess(sum(p.stat().st_size for p in files), 1_250_000)
        for mm in FOCALS:
            for d in DEPTHS:
                self.assertEqual(frame(mm, d).shape, (243, 516, 3), (mm, d))

    def test_each_focal_enlarges_the_same_focused_subject(self):
        # Maximum teal ceramic span below the bouquet. The rounded belly moves
        # vertically as focal length changes, so measure the region, not one row.
        spans = []
        for mm in FOCALS:
            im = frame(mm, 'open')[150:239, 111:405]
            teal = (im[..., 0]+28 < im[..., 1]) & (abs(im[..., 1]-im[..., 2]) < 40) & (im[..., 2] > im[..., 0]+25)
            spans.append(int(teal.sum(axis=1).max()))
        self.assertTrue(all(a < b for a, b in zip(spans, spans[1:])), spans)
        self.assertGreater(spans[-1], 2 * spans[0], spans)

    def test_close_aperture_restores_background_not_subject_detail(self):
        for mm in (14, 50, 200):
            # Focused ceramic interior avoids JPEG block overlap with the silhouette.
            fixed = [frame(mm, d)[176:189, 250:267] for d in DEPTHS]
            self.assertLess(max(abs(fixed[0]-q).mean() for q in fixed[1:]), 1.5, mm)
            # Offset from the flower. Contains window frame and foliage, not the subject.
            scores = [focus_detail(frame(mm, d)[12:126, 390:470]) for d in DEPTHS]
            self.assertTrue(all(a < b for a,b in zip(scores,scores[1:])), (mm,scores))
            self.assertGreater(scores[-1], 3 * scores[0], (mm,scores))


if __name__ == '__main__':
    unittest.main()
