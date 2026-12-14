# 字体子集：把 Noto Serif SC（可变字重）与 Ma Shan Zheng（马善政毛笔楷）裁成只含游戏里用到的字。
# 用法：pip install fonttools brotli
#       python3 src/dev/fonts.py <NotoSerifSC[wght].ttf> <MaShanZheng-Regular.ttf>
# 字表 = src/ 与 index.html 里出现的所有字 + ASCII + 常用标点。改了文案就重跑一次。
# 两款字体均为 SIL OFL 1.1，许可证随附在 assets/fonts/。
import glob, os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

root = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
chars = set(chr(c) for c in range(0x20, 0x7f)) | set('，。、；：？！“”‘’「」『』（）《》〈〉…—·～　')
for f in glob.glob(os.path.join(root, 'src', '**', '*.js'), recursive=True) + [os.path.join(root, 'index.html')]:
    chars |= set(c for c in open(f, encoding='utf-8').read() if ord(c) > 0x2E80)
text = ''.join(sorted(chars))
out = os.path.join(root, 'assets', 'fonts')

def sub(font, path):
    opt = subset.Options()
    opt.flavor = 'woff2'
    opt.layout_features = ['*']
    opt.name_IDs = ['*']
    s = subset.Subsetter(opt)
    s.populate(text=text)
    s.subset(font)
    font.flavor = 'woff2'
    font.save(path)
    print(path, os.path.getsize(path) // 1024, 'KB')

serif, brush = sys.argv[1], sys.argv[2]
for wght, name in [(400, 'cgp-serif-400.woff2'), (600, 'cgp-serif-600.woff2')]:
    f = instancer.instantiateVariableFont(TTFont(serif), {'wght': wght})
    sub(f, os.path.join(out, name))
sub(TTFont(brush), os.path.join(out, 'cgp-brush.woff2'))
print(len(text), 'chars')
