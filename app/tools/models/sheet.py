"""python sheet.py out.png cols w img... : review sheet (needs Pillow)."""
import sys
from PIL import Image, ImageDraw
out, cols, w, *files = sys.argv[1:]
cols, w = int(cols), int(w)
ims = [Image.open(f).convert('RGB') for f in files]
ims = [i.resize((w, round(i.height * w / i.width))) for i in ims]
h = max(i.height for i in ims)
s = Image.new('RGB', (cols * w, h * -(-len(ims) // cols)), (20, 20, 22))
for n, i in enumerate(ims):
    s.paste(i, (n % cols * w, n // cols * h))
    ImageDraw.Draw(s).text((n % cols * w + 8, n // cols * h + 6), files[n].replace('\\', '/').split('/')[-1], fill=(255, 255, 255))
s.save(out)
