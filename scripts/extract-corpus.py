#!/usr/bin/env python3
"""extracts native japanese sentence packs from local epubs + wiki-extracts.json into public/packs/."""

import argparse
import atexit
import datetime
import hashlib
import json
import os
import random
import re
import subprocess
import sys
import zipfile
from html.parser import HTMLParser
from pathlib import Path

from sudachipy import Dictionary, SplitMode

#THANK YOU CLAUDE FOR WRITING ALL THE REGEX I"M GOING TO DIE

ALLOWED_TEXT_RE = re.compile(
    r"^[\u3041-\u3093\u3094\u30A1-\u30F6\u30FC\u4E00-\u9FFF々、。！？「」・]+$"
)
#modern hiragana (ぁ-ん, ゔ) excluding ゐ(\u3090), ゑ(\u3091), ゎ(\u308E), ゕ(\u3095), ゖ(\u3096)
VALID_KANA_RE = re.compile(
    r"^[\u3041-\u308D\u308F\u3092-\u3094ー、。！？「」・]+$"
)
KANA_ONLY_RE = re.compile(r"^[\u3041-\u3094ー、。！？「」・]+$")
KATAKANA_ONLY_RE = re.compile(r"^[\u30A1-\u30F6ー]+$")
KANJI_RE = re.compile(r"[\u4E00-\u9FFF々]")
PUNCT_RE = re.compile(r"[^、。！？「」・]")
KATA_IN_RUBY_RE = re.compile(r"[\u30A1-\u30F6\u30FC]")

#explicit titles that has polluted my corpus...
#if you are reading this it is still good to learn this just saying
EXCLUDE_PATH_KEYWORDS = (
    "二次元ドリーム",
    "二次元ぷち",
    "ぷちぱら",
    "オトナ文庫",
    "UNREAL_PUBLISHING",
    "ＵＮＲＥＡＬ",
    "美少女文庫",
    "フランス書院",
    "キルタイム",
    "ヴァリアントノベルズ",
    "ジュブナイルポルノ",
    "エッチ",
    "痴漢",
    "淫",
    "凌辱",
    "陵辱",
    "輪姦",
    "孕ま",
    "子作り",
    "セックス",
    "アナル",
    "おっぱい",
    "寝取",
    "オフパコ",
    "肉玩具",
    "触手",
    "処女",
    "奴隷",
    "調教",
    "官能",
    "人妻",
    "エロ",
    "艶",
    "ハーレム",
    "発情",
    "快楽",
    "フェラ",
    "中出し",
    "絶頂",
    "愛液",
    "巨乳",
    "爆乳",
    "恥辱",
    "拘束",
    "媚薬",
    "売春",
    "娼婦",
    "風俗",
    "BL",
    "ボーイズラブ",
    "TL",
    "ティーンズラブ",
    "アンソロジー",
    "ガイド",
    "事典",
    "辞典",
    "問題集",
    "ドリル",
    "For_Beginners",
    "JLPT",
    "Learning_to_Read",
)

#skip publisher boilerplate
BOILERPLATE_SUBSTRINGS = (
    "無断で",
    "複製",
    "転載",
    "電子書籍",
    "初版",
    "底本",
    "発行",
    "株式会社",
    "著者",
    "あとがき",
    "カバー",
    "イラスト",
    "クリック",
    "ダウンロード",
    "ホームページ",
    "メールアドレス",
    "著作権",
    "ISBN",
    "目次",
    "解説",
    "奥付",
    "文庫",
    "出版",
    "書店",
    "承諾いただいた規約",
    "第三者に譲渡",
    "予告なく変更",
    "沢出来る",
)

PROPER_NOUN_STOPLIST = {
    "味方", "敵", "仲間", "自分", "相手", "人間", "子供", "大人",
    "先生", "部長", "社長", "会長", "世界", "社会", "時代", "場所",
    "時間", "理由", "意味", "問題", "方法", "結果", "事実", "現実",
    "状態", "状況", "関係", "存在", "意識", "気持ち",
}

#special cases (e.g お菓子作り, ビニール袋, 文字通り, 基礎付け, 地味好み)
RENDAKU_AFTER_NOUN = {
    "作り": "づくり",
    "袋": "ぶくろ",
    "通り": "どおり",
    "噺": "ばなし",
    "付け": "づけ",
    "付ける": "づける",
    "好み": "ごのみ",
    "不足": "ぶそく",
}

#tokenizer-independent word readings, shared with the app's kuromoji overrides (scripts/build-reading-overrides.ts)
WORD_READINGS_PATH = Path(__file__).resolve().parent / "word-readings.json"
#sudachi-only quirks, not wrong in kuromoji
SUDACHI_READING_QUIRKS = {
    #sudachi dictionary reads 一回 as いちかい (wtf), should be いっかい.
    "一回": "いっかい",
    "訳し": "やくし",
    #sudachi splits 熱力学的 as 熱力|学的 so 熱力学 alone wouldn't match
    "熱力学的": "ねつりきがくてき",
}
WORD_READING_OVERRIDES = {
    **json.loads(WORD_READINGS_PATH.read_text(encoding="utf-8")),
    **SUDACHI_READING_QUIRKS,
}


def override_prefixes(table: dict[str, str]) -> set[str]:
    return {k[:i] for k in table for i in range(1, len(k) + 1)}


WORD_READING_PREFIXES = override_prefixes(WORD_READING_OVERRIDES)


def match_override(morphemes, start: int, limit: int, table: dict[str, str], prefixes: set[str]):
    """longest run of whole morphemes from start that's an override key (sudachi splits compounds like 熱力|学).
    returns (next morpheme idx, end offset, kana) or none."""
    buf = ""
    best = None
    for j in range(start, len(morphemes)):
        mj = morphemes[j]
        if mj.end() > limit:
            break
        buf += mj.surface()
        if buf not in prefixes:
            break
        if buf in table:
            best = (j + 1, mj.end(), table[buf])
    return best


#per-sentence reading fixes from a manual proofread, keyed by sha1(text)[:16] so no book text sits in the repo.
#value is a list of [wrong, right] kana pairs, or null to drop the sentence entirely
READING_FIXES_PATH = Path(__file__).resolve().parent / "reading-fixes.json"
READING_FIXES = json.loads(READING_FIXES_PATH.read_text(encoding="utf-8")) if READING_FIXES_PATH.exists() else {}
#this is for custom sentences that are not standard enough to be in sentences.ts but still need a ssot because it's not in any book or medium to extract (since it's modified)
EXTRA_SENTENCES_PATH = Path(__file__).resolve().parent / "extra-sentences.json"
EXTRA_SENTENCES = json.loads(EXTRA_SENTENCES_PATH.read_text(encoding="utf-8")) if EXTRA_SENTENCES_PATH.exists() else []


def apply_reading_fixes(plain: str, kana: str) -> str | None:
    key = hashlib.sha1(plain.encode("utf-8")).hexdigest()[:16]
    if key not in READING_FIXES:
        return kana
    pairs = READING_FIXES[key]
    if pairs is None:
        return None
    for wrong, right in pairs:
        kana = kana.replace(wrong, right)
    return kana

#character names whose reading differs from the dictionary word, applied only to books whose source label contains the author
AUTHOR_READING_OVERRIDES = {
    "西尾維新": {"撫子": "なでこ"},
    "日向夏": {"猫猫": "まおまお"},
    "米澤穂信": {"小佐内": "おさない"},
    "筒井康隆": {"一夫": "かずお", "和子": "かずこ"},
    "谷崎潤一郎": {"お遊": "おゆう"},
    "村上春樹": {"免色": "めんしき"},
    "小野不由美": {"尚隆": "なおたか"},
}

KYUUJITAI_CHARS = set(
    "續澤國學體壓櫻氣劍廣實寫壽從處條乘眞盡粹鐵點傳黨獨發變邊萬默藥與餘龍靈灣"
)

ARCHAIC_PATTERNS = (
    "ゐ",
    "ゑ",
    "やう",
    "いふ",
    "さう",
    "云ふ",
    "思ふ",
    "言ふ",
    "思ひ",
    "願ひ",
    "いづこ",
    "いづれ",
    "あらう",
    "ならう",
    "せう",
    "たうとう",
    "つた。",
    "つて",
    "つてる",
    "つてゐ",
    "ゐる",
    "ゐた",
    "でござい",
    "候",
    "ふなり",
    "べからず",
)


#historical japanese is a mess so we need to handle this
HISTORICAL_KANA_RE = re.compile(
    r"だらう|でせう|ませう|やう(?:に|な|だ|で|か|と)|さう(?:だ|な|に|で)"
    r"|(?:思|言|云|行|買|違|向|笑|洗|問|追|逢|合|食|使|従|失|争|戦)ふ"
    r"|[ゐゑ]|てゐ|てふ"
)

#pre-war typesetting uses full-size つ for the sokuon (だつた, あつぱれ), which breaks romaji typing.
#modern spelling never puts つ before the p-row.
ARCHAIC_SOKUON_P_ROW_RE = re.compile(r"つ[ぱぴぷぺぽ]")


#more rubbish that the archaic japanese has left us
def has_archaic_sokuon(morphemes) -> bool:
    """true if full-size つ is standing in for っ (verbs/adj/aux ending in つ before た/て,
    or stray つた after a predicate/か; leaves ためつすがめつ and かつて alone)."""
    for i, m in enumerate(morphemes):
        surface = m.surface()
        pos = m.part_of_speech()[0]
        nxt = morphemes[i + 1].surface() if i + 1 < len(morphemes) else ""
        if (
            surface.endswith("つ")
            and not (surface == "つ" and pos in ("助詞", "助動詞"))
            and pos in ("動詞", "形容詞", "助動詞", "接続詞")
            and nxt[:1] in ("た", "て")
        ):
            return True
        if surface in ("つた", "つて", "つたら", "つたり") and i > 0:
            prev = morphemes[i - 1]
            if prev.part_of_speech()[0] in ("助動詞", "形容詞", "動詞") or prev.surface() == "か":
                return True
    return False

#7 domain buckets so packs aren't all light novels (gives balanced corpus)
PRIORITY_GROUPS = {
    "science_math": [
        "数学", "物理", "化学", "生物", "科学", "宇宙", "量子", "統計", "確率",
        "医学", "医療", "脳", "心理", "工学", "技術", "AI", "コンピュータ",
        "プログラミング", "アルゴリズム", "養老孟司", "福岡伸一",
    ],
    "society_econ": [
        "経済", "金融", "政治", "法律", "憲法", "歴史", "日本史", "世界史",
        "戦国", "幕末", "社会", "哲学", "思想", "ビジネス", "経営", "企業",
        "池井戸潤", "司馬遼太郎", "新書",
    ],
    "arts_pop": [
        "音楽", "ピアノ", "交響曲", "ジャズ", "映画", "ドラマ", "演劇",
        "歌舞伎", "落語", "アニメ", "漫画", "ゲーム", "美術", "建築",
        "芸術", "写真", "恩田陸",
    ],
    "lifestyle": [
        "料理", "食", "ラーメン", "酒", "珈琲", "コーヒー", "旅", "紀行",
        "鉄道", "スポーツ", "野球", "サッカー", "登山", "自然", "暮らし",
        "日常", "随筆", "エッセイ", "礼法", "マナー",
    ],
    "classic": [
        "中島敦", "芥川龍之介", "太宰", "三島由紀夫", "川端康成", "夏目漱石",
        "谷崎潤一郎", "江戸川乱歩", "坂口安吾", "宮沢賢治", "横光利一", "森鴎外",
    ],
    "fiction": [
        "森見登美彦", "京極夏彦", "西尾維新", "米澤穂信", "伊坂幸太郎",
        "東野圭吾", "宮部みゆき", "貴志祐介", "小野不由美", "上橋菜穂子",
        "綾辻行人", "乙一", "原田マハ", "星新一", "小松左京", "筒井康隆",
        "村上春樹", "夢枕獏",
    ],
    "light_novel": [
        "長月", "安里アサト", "安里_アサト", "丸山_くがね", "理不尽な孫の手",
        "支倉", "川原_礫", "川原礫", "衣笠", "日向_夏", "カルロ・ゼン",
        "奈須きのこ", "十文字青", "蝸牛_くも", "榎宮_祐", "暁_なつめ",
        "涼宮ハルヒ", "鎌池和馬", "渡航",
    ],
}

NONFICTION_DOMAINS = {"science_math", "society_econ", "arts_pop", "lifestyle"}

TARGET_COUNTS = {
    "everyday": 900,
    "popular": 900,
    "literature": 900,
    "advanced": 800,
    "long": 600,
    "esoteric": 400,
}

PASSAGE_MIN_LEN = 140
PASSAGE_MAX_LEN = 240
PASSAGE_MAX_KANA = 440


def katakana_to_hiragana(text: str) -> str:
    out = []
    for ch in text:
        code = ord(ch)
        if 0x30A1 <= code <= 0x30F6:
            out.append(chr(code - 0x60))
        else:
            out.append(ch)
    return "".join(out)


class RubyXHTMLParser(HTMLParser):
    """extracts paragraphs as (text, ruby_or_none) token lists."""

    def __init__(self):
        super().__init__()
        self.paragraphs = []
        self.cur = []
        self.in_ruby = False
        self.in_rt = False
        self.in_rp = False
        self.ruby_base = []
        self.ruby_rt = []
        self.skip_depth = 0

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("script", "style", "head", "title", "nav"):
            self.skip_depth += 1
            return
        if self.skip_depth:
            return
        if tag in ("p", "div", "li"):
            if self.cur:
                self.paragraphs.append(self.cur)
                self.cur = []
        elif tag == "ruby":
            self.in_ruby = True
            self.ruby_base = []
            self.ruby_rt = []
        elif tag == "rt":
            self.in_rt = True
        elif tag == "rp":
            self.in_rp = True

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in ("script", "style", "head", "title", "nav"):
            self.skip_depth = max(0, self.skip_depth - 1)
            return
        if self.skip_depth:
            return
        if tag in ("p", "div", "li"):
            if self.cur:
                self.paragraphs.append(self.cur)
                self.cur = []
        elif tag == "rt":
            self.in_rt = False
        elif tag == "rp":
            self.in_rp = False
        elif tag == "ruby":
            base = "".join(self.ruby_base).strip()
            rt = "".join(self.ruby_rt).strip()
            if base:
                self.cur.append((base, rt if rt else None))
            self.in_ruby = False
            self.ruby_base = []
            self.ruby_rt = []

    def handle_data(self, data):
        if self.skip_depth or self.in_rp:
            return
        if self.in_ruby:
            if self.in_rt:
                self.ruby_rt.append(data)
            else:
                self.ruby_base.append(data)
        else:
            if data:
                self.cur.append((data, None))


def split_paragraph_into_sentences(tokens):
    """splits paragraph tokens into sentences ending in 。！？"""
    sentences = []
    cur = []
    for base, rt in tokens:
        base_clean = base.replace("\u3000", "").replace(" ", "").replace("\n", "").replace("\r", "")
        if not base_clean:
            continue
        if rt is not None:
            rt_clean = rt.replace("\u3000", "").replace(" ", "").replace("\n", "").replace("\r", "")
            cur.append((base_clean, rt_clean))
            continue
        parts = re.split(r"(?<=[。！？])", base_clean)
        for part in parts:
            if not part:
                continue
            cur.append((part, None))
            if part[-1] in "。！？":
                sentences.append(cur)
                cur = []
    if cur:
        sentences.append(cur)
    return sentences


WIDEN_SMALL_KANA = str.maketrans("ゃゅょっぁぃぅぇぉ", "やゆよつあいうえお")
POTENTIAL_LARGE_KANA = tuple("やゆよつあいうえお")


def normalize_large_kana_ruby(base: str, rt_hira: str, tokenizer) -> str:
    """fixes publisher large-kana ruby (e.g. 繁盛<rt>はんじよう</rt> -> はんじょう) when sudachi agrees."""
    if not any(ch in rt_hira for ch in POTENTIAL_LARGE_KANA):
        return rt_hira
    try:
        ms = tokenizer.tokenize(base, SplitMode.C)
        if ms and not any(m.is_oov() for m in ms):
            sudachi_hira = katakana_to_hiragana("".join(m.reading_form() for m in ms))
            if (
                sudachi_hira != rt_hira
                and VALID_KANA_RE.match(sudachi_hira)
                and sudachi_hira.translate(WIDEN_SMALL_KANA) == rt_hira
            ):
                return sudachi_hira
    except Exception:
        pass
    return rt_hira


def normalize_ruby_reading(base: str, rt: str, tokenizer) -> str | None:
    """validates publisher <rt>; drops katakana gikun/ateji over kanji."""
    if not rt:
        return None
    if KATA_IN_RUBY_RE.search(rt) and KANJI_RE.search(base):
        return None
    hira = katakana_to_hiragana(rt)
    if not VALID_KANA_RE.match(hira):
        return None
    return normalize_large_kana_ruby(base, hira, tokenizer)


def build_hybrid_kana(sent_tokens, tokenizer, extra_overrides=None):
    """builds (plain, kana, ruby_count, ruby_words) from publisher ruby + sudachi, or returns none."""
    extra_prefixes = override_prefixes(extra_overrides) if extra_overrides else set()
    plain_parts = []
    ruby_spans = []
    ruby_words: list[str] = []
    seen_rw: set[str] = set()
    pos = 0

    for base, rt in sent_tokens:
        start = pos
        end = pos + len(base)
        plain_parts.append(base)
        if rt is not None:
            norm_rt = normalize_ruby_reading(base, rt, tokenizer)
            if norm_rt is None:
                return None
            ruby_spans.append((start, end, norm_rt))
            for krun in re.findall(r"[\u4E00-\u9FFF々]+", base):
                if krun not in seen_rw:
                    seen_rw.add(krun)
                    ruby_words.append(krun)
        pos = end

    plain = "".join(plain_parts)

    if not (18 <= len(plain) <= 85):
        return None
    if plain[-1] not in "。！？":
        return None
    if not ALLOWED_TEXT_RE.match(plain):
        return None
    if plain.count("「") != plain.count("」"):
        return None
    if plain.count("『") != plain.count("』"):
        return None
    if plain[0] in "」』）、。・":
        return None
    #drop kanbun-kakikudashi (no hiragana, lots of kanji + katakana)
    if not re.search(r"[\u3041-\u3094]", plain) and len(KANJI_RE.findall(plain)) >= 3 and len(re.findall(r"[\u30A1-\u30F6]", plain)) >= 2:
        return None
    #drop bare quote-only dialogue lines
    if plain.startswith("「") and plain.endswith("」"):
        return None
    #drop mid-sentence conjunction starts
    if plain.startswith(("が、", "けれど、", "しかし、", "だが、", "そして、", "また、", "なお、")):
        return None
    for bp in BOILERPLATE_SUBSTRINGS:
        if bp in plain:
            return None
    for ar in ARCHAIC_PATTERNS:
        if ar in plain:
            return None
    if HISTORICAL_KANA_RE.search(plain):
        return None
    if any(ch in KYUUJITAI_CHARS for ch in plain):
        return None
    if re.search(r"[\u4E00-\u9FFF]つ(?:た|て[いる]?|てる)", plain):
        return None
    if ARCHAIC_SOKUON_P_ROW_RE.search(plain):
        return None

    #mode c keeps compounds together
    morphemes = list(tokenizer.tokenize(plain, SplitMode.C))
    if not morphemes:
        return None
    if has_archaic_sokuon(morphemes):
        return None

    #normalise split 並字ルビ spans that match a single sudachi morpheme so like 繁|盛 -> はんじょう
    if ruby_spans:
        for m in morphemes:
            if m.is_oov():
                continue
            ms_start, ms_end = m.begin(), m.end()
            covering = [
                idx
                for idx, (rs, re_, _) in enumerate(ruby_spans)
                if rs >= ms_start and re_ <= ms_end
            ]
            if not covering:
                continue
            first_i, last_i = covering[0], covering[-1]
            if (
                ruby_spans[first_i][0] == ms_start
                and ruby_spans[last_i][1] == ms_end
                and all(
                    ruby_spans[covering[k]][1] == ruby_spans[covering[k + 1]][0]
                    for k in range(len(covering) - 1)
                )
            ):
                combined_rt = "".join(ruby_spans[i][2] for i in covering)
                if any(ch in combined_rt for ch in POTENTIAL_LARGE_KANA):
                    sudachi_hira = katakana_to_hiragana(m.reading_form() or "")
                    if (
                        sudachi_hira
                        and sudachi_hira != combined_rt
                        and VALID_KANA_RE.match(sudachi_hira)
                        and sudachi_hira.translate(WIDEN_SMALL_KANA) == combined_rt
                    ):
                        ruby_spans[first_i : last_i + 1] = [(ms_start, ms_end, sudachi_hira)]

    #collect kanji proper nouns for names furigana (srsly it's always the names)
    for m in morphemes:
        pos_tags = m.part_of_speech()
        if len(pos_tags) >= 2 and pos_tags[0] == "名詞" and pos_tags[1] == "固有名詞":
            if m.surface() in PROPER_NOUN_STOPLIST:
                continue
            for krun in re.findall(r"[\u4E00-\u9FFF々]+", m.surface()):
                if krun in PROPER_NOUN_STOPLIST:
                    continue
                if krun not in seen_rw:
                    seen_rw.add(krun)
                    ruby_words.append(krun)

    kana_out = []
    ruby_idx = 0
    m_idx = 0
    cursor = 0

    while cursor < len(plain):
        if ruby_idx < len(ruby_spans) and cursor == ruby_spans[ruby_idx][0]:
            r_start, r_end, r_kana = ruby_spans[ruby_idx]
            kana_out.append(r_kana)
            cursor = r_end
            ruby_idx += 1
            while m_idx < len(morphemes) and morphemes[m_idx].end() <= cursor:
                m_idx += 1
            continue

        while m_idx < len(morphemes) and morphemes[m_idx].end() <= cursor:
            m_idx += 1
        if m_idx >= len(morphemes):
            return None

        m = morphemes[m_idx]
        m_start, m_end = m.begin(), m.end()

        #bail if a morpheme straddles an upcoming ruby span
        if ruby_idx < len(ruby_spans) and m_end > ruby_spans[ruby_idx][0]:
            return None
        if m_start != cursor:
            return None

        ruby_limit = ruby_spans[ruby_idx][0] if ruby_idx < len(ruby_spans) else len(plain)

        ov_match = (
            extra_overrides and match_override(morphemes, m_idx, ruby_limit, extra_overrides, extra_prefixes)
        ) or match_override(morphemes, m_idx, ruby_limit, WORD_READING_OVERRIDES, WORD_READING_PREFIXES)

        surf = m.surface()
        if ov_match:
            next_idx, next_end, ov_kana = ov_match
            kana_out.append(ov_kana)
            cursor = next_end
            m_idx = next_idx
            continue
        elif (
            surf in RENDAKU_AFTER_NOUN
            and m_idx > 0
            and morphemes[m_idx - 1].part_of_speech()[:2] in (("名詞", "普通名詞"), ("形状詞", "一般"))
        ):
            kana_out.append(RENDAKU_AFTER_NOUN[surf])
        elif (
            surf == "一"
            and m_idx + 1 < len(morphemes)
            and morphemes[m_idx + 1].surface().startswith("回")
        ):
            #一|回生 and 一|回目 split before the counter but still geminate
            kana_out.append("いっ")
        elif (
            surf == "踵"
            and m_idx + 2 < len(morphemes)
            and morphemes[m_idx + 1].surface() == "を"
            and morphemes[m_idx + 2].surface().startswith("返")
        ):
            #SUDACHI AGAIN! 踵を返す is きびすをかえす but 踵 stays かかと
            kana_out.append("きびす")
        elif (
            surf.startswith("吐")
            and m.reading_form().startswith("ハ")
            and m_idx >= 2
            and morphemes[m_idx - 1].surface() == "を"
            and morphemes[m_idx - 2].reading_form() == "タメイキ"
        ):
            #ため息を吐く is ためいきをつく (吐い→つい, 吐き→つき); plain 息を吐く stays はく
            kana_out.append("つ" + katakana_to_hiragana(m.reading_form()[1:]))
        elif (
            surf == "他"
            and m_idx + 1 < len(morphemes)
            and morphemes[m_idx + 1].surface() in ("の", "に")
            and not (m_idx > 0 and morphemes[m_idx - 1].surface() == "その")
        ):
            #他の / 他に meaning "other" reads ほか; その他 keeps そのた
            kana_out.append("ほか")
        elif (
            surf == "何"
            and m.reading_form() == "ナン"
            and (plain[m_end : m_end + 1] in ("を", "が", "も", "か") or plain[m_end:].startswith(("よりも", "やら")))
        ):
            #何を / 何が / 何も / 何か / 何よりも / 何やら read なに; sudachi likes なん
            kana_out.append("なに")
        elif (
            surf == "等"
            and m_idx > 0
            and morphemes[m_idx - 1].part_of_speech()[0] in ("動詞", "形容詞", "助動詞")
        ):
            #つかめない等 / 読む等: after a verb or adjective 等 is always など
            kana_out.append("など")
        elif surf.startswith("言") and m.reading_form().startswith("ユ"):
            #言う as ゆう is how it sounds, but the standard kana (and what people type) is いう
            kana_out.append("い" + katakana_to_hiragana(m.reading_form()[1:]))
        elif surf == "訳" and m.reading_form() == "ワケ" and plain[m_end:].startswith("し"):
            kana_out.append("やく")
        elif (
            surf == "中"
            and m.reading_form() == "チュウ"
            and plain[m_end:].startswith("には")
            and (
                m_idx == 0
                or morphemes[m_idx - 1].surface()[-1] in "、。！？「」・はがをにでともへ"
                or morphemes[m_idx - 1].part_of_speech()[0]
                in ("補助記号", "助詞", "連体詞", "接続詞", "動詞", "形容詞", "副詞")
            )
        ):
            kana_out.append("なか")
        elif KANA_ONLY_RE.match(surf):
            #pure hiragana keeps は/へ/を as-is
            kana_out.append(surf)
        elif KATAKANA_ONLY_RE.match(surf):
            #pure katakana keeps em dashes intact
            kana_out.append(katakana_to_hiragana(surf))
        else:
            if m.is_oov():
                return None
            rf = m.reading_form()
            if not rf:
                return None
            hira = katakana_to_hiragana(rf)
            #sudachi occasionally spits raw kanji or weird symbols...
            if not VALID_KANA_RE.match(hira):
                return None
            kana_out.append(hira)

        cursor = m_end
        m_idx += 1

    kana = apply_reading_fixes(plain, "".join(kana_out))
    if kana is None:
        return None

    if not VALID_KANA_RE.match(kana):
        return None
    if PUNCT_RE.sub("", plain) != PUNCT_RE.sub("", kana):
        return None
    if len(kana) < 16 or len(kana) > 150:
        return None

    return plain, kana, len(ruby_spans), ruby_words


def normalize_source(author: str, title: str) -> str:
    """formats source as author『title』, stripping duplicate author prefixes and keeping anthologies authorless."""
    author = re.sub(r"[\s　]+", "", author).strip()
    title = re.sub(r"[\s　]+", " ", title).strip(" -　・：:／/")

    if author:
        title_nospace = re.sub(r"[\s　]+", "", title)
        if title_nospace.startswith(author):
            #consume len(author) non-space chars from title
            consumed = 0
            idx = 0
            while idx < len(title) and consumed < len(author):
                if not title[idx].isspace() and title[idx] != "\u3000":
                    consumed += 1
                idx += 1
            rest = title[idx:].strip(" -　・：:／/")
            if rest:
                return f"{author}『{rest}』"
            return f"『{title}』"
        if author in title_nospace:
            return f"『{title}』"
        return f"{author}『{title}』"

    #no author metadata: infer single-author omnibus if no ・
    if "・" not in title:
        m = re.match(
            r"^([^\s　]{2,8}(?:[\s　][^\s　]{1,5})?)[\s　]*(作品全集.*|全集.*|中期傑作選.*|傑作選.*|短篇傑作選.*|短編集.*|選集.*)$",
            title,
        )
        if m:
            inferred_author = re.sub(r"[\s　]+", "", m.group(1))
            rest = m.group(2).strip(" -　・：:／/")
            if inferred_author and rest and inferred_author not in ("文豪", "日本", "世界", "現代", "名作"):
                return f"{inferred_author}『{rest}』"

    return f"『{title}』"


def clean_book_source(epub_path: Path, root: Path) -> str:
    rel = epub_path.relative_to(root)
    parts = rel.parts
    stem = epub_path.stem
    #strip filename clutter nonsense
    stem = re.sub(r"\([^)]*文庫[^)]*\)", "", stem)
    stem = re.sub(r"（[^）]*文庫[^）]*）", "", stem)
    stem = re.sub(r"\([^)]*新書[^)]*\)", "", stem)
    stem = re.sub(r"\([^)]*単行本[^)]*\)", "", stem)
    stem = re.sub(r"\([^)]*MFブックス[^)]*\)", "", stem)
    stem = re.sub(r"\[[^\]]+\]", "", stem)
    stem = re.sub(r"【[^】]+】", "", stem)
    stem = stem.replace("_", " ").strip(" -　")
    if len(stem) > 28:
        stem = stem[:28].rstrip()

    author = ""
    if len(parts) >= 2:
        cand = parts[0].replace("_", "").strip()
        if cand and cand not in ("Unknown", "YuriYuru") and len(cand) <= 14 and "&" not in cand:
            author = cand

    return normalize_source(author, stem)


#top-3k jp wiki proper nouns 
#everyone knows these so skip nameWorks (furigana stuff)
COMMON_NAMES = {
    '日本', '昭和', '東京', '平成', '所', '大阪', '全', '明治', '高', '金', '中国', '京都', '史', '北海道', '達', '広島', '権',
    'アメリカ合衆国', '福岡', '名古屋', '千', '横浜', '森', '江戸', '新潟', '正', '大正', '韓国', '千葉', '愛知', '日本テレビ',
    'テレビ朝日', '鈴木', '行', '聖', '山口', '岡山', '埼玉', '神戸', '長野', '田中', '堂', '神奈川', '兵庫', '佐藤', '福島', '原',
    '静岡', '中村', '仙台', '長崎', '沖縄', '熊本', '九州', '高橋', '松本', '岐阜', '通', '講談社', '秋田', '鹿児島', '石川', '札幌',
    '明', '吉田', '台湾', '宗', '国鉄', '山本', '武', '小林', '清', '山田', '太郎', '領', '太', '関東', '準', '奈良', '富山',
    '伊藤', '茨城', '渡辺', '朝鮮', '徳島', '東映', '加藤', '宮城', 'テレビ東京', '東日本', '東北', '清水', '新宿', '大分', '井上',
    '宮崎', '泉', '青森', '関西', '東海', '仁', '欧州', '藤原', '李', '山形', '福井', '米国', '翼', '永', '町村', '守', '純',
    '川崎', '池田', 'ソ連', '岩手', '栃木', '東京大学', '東宝', '徳川', '三重', '鳥取', '和歌山', '隆', '周', '鎌倉', '阪神', '渋谷',
    '西日本', '角川', '治', '忠', '建', '弘', '英国', '有', '豊', '木村', '香川', '大和', '香港', '単', '民主党', '康', '佐賀',
    '高知', '高松', '愛媛', '北京', '金沢', '山梨', '司', '生月', '太平洋', '四国', '優', '定', '群馬', '剛', '自衛隊', '近鉄',
    '前田', '江', '滋賀', '中野', '太田', '佐々木', '恵', '悪魔', '張', '中山', '中島', '松山', '山崎', '上野', '連', '福', '桂',
    '健', '久', '中華人民共和国', '武田', '上海', '進', '修', '堺', '富士', '橋本', '漢', '伊勢', '市川', '茂', '一郎', '劉',
    '集英社', '岡田', '博', '村上', '小川', '中日', '広', '呉', '三郎', '舞', '小学館', '歩', '和田', '嘉', '泰', '装', '松平',
    '田村', '淳', '中川', '岡崎', '上田', '唐', '島根', '大野', '北九州', '高田', '石井', '山下', '昌', '忍', '彩', '徹', '寛',
    '好', '大島', '青山', '智', '頼', '宏', '織田', '大宮', '後藤', '早稲田大学', '青木', '浩', '浜松', '幸', '共産党', '宝塚',
    '鶴', '近藤', '坂本', '秀', '長谷川', '斎藤', '平安'
}


def extract_name_words(plain: str, tokenizer) -> list[str]:
    """kanji proper nouns minus common ones (drives default 'names' furigana)."""
    out: list[str] = []
    for m in tokenizer.tokenize(plain, SplitMode.C):
        surface = m.surface()
        if m.part_of_speech()[1] != "固有名詞" or not KANJI_RE.search(surface):
            continue
        if surface in COMMON_NAMES or surface in PROPER_NOUN_STOPLIST or surface in out:
            continue
        out.append(surface)
    return out


def kata_to_hira(s: str) -> str:
    return "".join(chr(ord(c) - 0x60) if "\u30a1" <= c <= "\u30f6" else c for c in s)


def extract_unusual_readings(ruby_words: list[str], kana: str, tokenizer) -> list[str]:
    """book-ruby words (2+ kanji) whose printed reading differs from sudachi (e.g. 鈴夏=すずか, 玉響=たまゆら)."""
    out: list[str] = []
    for w in ruby_words:
        if w in COMMON_NAMES or len(KANJI_RE.findall(w)) < 2:
            continue  #per-kanji ruby naturally differs from compound readings; skip common names like 日本
        reading = kata_to_hira("".join(m.reading_form() for m in tokenizer.tokenize(w, SplitMode.C)))
        if KANJI_RE.search(reading):
            continue  #unknown to dict so let 'rare' furigana handle it
        if reading not in kana and w not in out:
            out.append(w)
    return out


#everyday words whose non-joyo kanji shouldn't bump rare_cnt into lv.4/5
#single source of truth lives in src/engine/difficulty.ts via a persistent node worker
_CLASSIFIER_PROC: subprocess.Popen | None = None


def _get_classifier_proc() -> subprocess.Popen:
    global _CLASSIFIER_PROC
    if _CLASSIFIER_PROC is None or _CLASSIFIER_PROC.poll() is not None:
        script = Path(__file__).resolve().parent / "classify-sentences.mjs"
        _CLASSIFIER_PROC = subprocess.Popen(
            ["node", str(script)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
        )
        atexit.register(_close_classifier_proc)
    return _CLASSIFIER_PROC


def _close_classifier_proc() -> None:
    global _CLASSIFIER_PROC
    if _CLASSIFIER_PROC is not None:
        try:
            if _CLASSIFIER_PROC.stdin:
                _CLASSIFIER_PROC.stdin.close()
            _CLASSIFIER_PROC.wait(timeout=3)
        except Exception:
            _CLASSIFIER_PROC.kill()
        _CLASSIFIER_PROC = None


def classify_sentence(
    plain: str,
    kana: str,
    ruby_count: int,
    group: str,
    name_words: list[str] | None = None,
) -> tuple[str, int]:
    proc = _get_classifier_proc()
    payload = {
        "plain": plain,
        "rubyCount": ruby_count,
        "nonfiction": group in NONFICTION_DOMAINS or group == "nonfiction_biz",
        "nameWords": name_words or [],
    }
    assert proc.stdin is not None and proc.stdout is not None
    proc.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
    proc.stdin.flush()
    raw = proc.stdout.readline()
    if not raw:
        raise RuntimeError("classify-sentences.mjs exited unexpectedly")
    res = json.loads(raw)
    return res["category"], int(res["difficulty"])


def load_builtin_texts(sentences_ts_path: Path) -> set[str]:
    if not sentences_ts_path.exists():
        return set()
    content = sentences_ts_path.read_text(encoding="utf-8")
    return set(re.findall(r"text:\s*'([^']+)'", content))


def normalize_author_key(epub_path: Path, root: Path) -> str:
    rel = epub_path.relative_to(root)
    if len(rel.parts) >= 2:
        raw = rel.parts[0]
        raw = re.split(r"[&_＆・／/]", raw)[0]
        raw = re.sub(r"[\s_　\[\]（）()【】]", "", raw).lower()
        if raw and raw not in ("unknown", "yuriyuru"):
            return raw
    return ""


def normalize_series_key(epub_path: Path) -> str:
    stem = epub_path.stem
    stem = re.sub(r"\[[^\]]+\]|【[^】]+】|\([^)]*\)|（[^）]*）", "", stem)
    stem = re.sub(r"[\s_　:：─―\-~～0-9０-９一二三四五六七八九十上下前後巻]+", "", stem)
    return stem[:6].lower()


def discover_books(source_dir: Path, max_books: int) -> list[tuple[Path, str]]:
    """walks source_dir, skips r18/junk, caps 1 book per author & series, and interleaves across buckets."""
    buckets = {k: [] for k in PRIORITY_GROUPS}
    buckets["other"] = []

    for dirpath, _, filenames in os.walk(source_dir):
        if any(ex in dirpath for ex in EXCLUDE_PATH_KEYWORDS):
            continue
        for fn in filenames:
            if not fn.lower().endswith(".epub"):
                continue
            full = os.path.join(dirpath, fn)
            if any(ex in fn for ex in EXCLUDE_PATH_KEYWORDS):
                continue
            p = Path(full)
            matched = "other"
            for grp, kws in PRIORITY_GROUPS.items():
                if any(kw in full for kw in kws):
                    matched = grp
                    break
            buckets[matched].append(p)

    rng = random.Random(42)
    seen_authors: set[str] = set()
    seen_series: set[str] = set()

    quotas = {
        "science_math": 55,
        "society_econ": 55,
        "arts_pop": 55,
        "lifestyle": 55,
        "classic": 50,
        "fiction": 55,
        "light_novel": 50,
        "other": 45,
    }

    per_group_picked: dict[str, list[tuple[Path, str]]] = {g: [] for g in quotas}

    for grp, quota in quotas.items():
        paths = buckets[grp]
        rng.shuffle(paths)
        for p in paths:
            ak = normalize_author_key(p, source_dir)
            sk = normalize_series_key(p)
            if ak and ak in seen_authors:
                continue
            if sk and len(sk) >= 3 and sk in seen_series:
                continue
            if ak:
                seen_authors.add(ak)
            if sk and len(sk) >= 3:
                seen_series.add(sk)
            per_group_picked[grp].append((p, grp))
            if len(per_group_picked[grp]) >= quota:
                break

    #round-robin across all 7 buckets and others (prob give balanced corpus to type)
    interleaved: list[tuple[Path, str]] = []
    group_order = [
        "science_math", "society_econ", "arts_pop", "lifestyle",
        "classic", "fiction", "light_novel", "other",
    ]
    max_len = max((len(v) for v in per_group_picked.values()), default=0)
    for i in range(max_len):
        for g in group_order:
            if i < len(per_group_picked[g]):
                interleaved.append(per_group_picked[g][i])

    return interleaved[:max_books]


def _balanced_quotes(text: str) -> bool:
    return (
        not re.match(r"^[」』）、。・]", text)
        and text.count("「") == text.count("」")
        and text.count("『") == text.count("』")
    )


def build_passages_from_runs(
    runs: list[list[tuple[str, str, int, list[str], list[str]]]],
    group: str,
    source_label: str,
    seed_key: str,
    max_passages: int = 4,
) -> list[dict]:
    """stitches consecutive clean sentences into 140-240 char typeracer-style passages."""
    candidates: list[dict] = []
    seen_texts: set[str] = set()
    for run in runs:
        i = 0
        n = len(run)
        while i < n:
            plain_parts: list[str] = []
            kana_parts: list[str] = []
            ruby_cnt = 0
            ruby_words: list[str] = []
            name_words: list[str] = []
            total_len = 0
            total_kana = 0
            j = i
            while j < n:
                p, k, rc, rw, nw = run[j]
                if total_len + len(p) > PASSAGE_MAX_LEN or total_kana + len(k) > PASSAGE_MAX_KANA:
                    break
                plain_parts.append(p)
                kana_parts.append(k)
                ruby_cnt += rc
                for w in rw:
                    if w not in ruby_words:
                        ruby_words.append(w)
                for w in nw:
                    if w not in name_words:
                        name_words.append(w)
                total_len += len(p)
                total_kana += len(k)
                j += 1
                if total_len >= PASSAGE_MIN_LEN and len(plain_parts) >= 2:
                    joined = "".join(plain_parts)
                    if _balanced_quotes(joined):
                        break

            if total_len >= PASSAGE_MIN_LEN and len(plain_parts) >= 2:
                joined_plain = "".join(plain_parts)
                joined_kana = "".join(kana_parts)
                if joined_plain not in seen_texts and _balanced_quotes(joined_plain):
                    cat, diff = classify_sentence(joined_plain, joined_kana, ruby_cnt, group, name_words)
                    if cat == "long":
                        seen_texts.add(joined_plain)
                        entry: dict = {
                            "category": "long",
                            "text": joined_plain,
                            "kana": joined_kana,
                            "difficulty": diff,
                            "source": source_label,
                        }
                        if ruby_words:
                            entry["rubyWords"] = ruby_words
                        if name_words:
                            entry["nameWords"] = name_words
                        candidates.append(entry)
                        i = j
                        continue
            i += 1

    if len(candidates) > max_passages:
        rng = random.Random(hash(seed_key) & 0xFFFFFFFF)
        rng.shuffle(candidates)
        candidates = candidates[:max_passages]
    return candidates


def extract_book_sentences(epub_path: Path, group: str, root: Path, tokenizer, max_per_book: int):
    results = []
    passage_runs: list[list[tuple[str, str, int, list[str], list[str]]]] = []
    source_label = clean_book_source(epub_path, root)
    author_overrides = next(
        (o for author, o in AUTHOR_READING_OVERRIDES.items() if author in source_label),
        {},
    )
    try:
        with zipfile.ZipFile(epub_path, "r") as zf:
            xhtmls = sorted(
                n
                for n in zf.namelist()
                if n.lower().endswith((".xhtml", ".html", ".htm"))
                and not any(k in n.lower() for k in ("toc", "nav", "cover", "colophon", "okuduke", "title"))
            )
            if not xhtmls:
                return [], []
            
            #sample chapters evenly across long books
            if len(xhtmls) > 24:
                step = len(xhtmls) / 24
                xhtmls = [xhtmls[int(i * step)] for i in range(24)]

            local_seen = set()
            for name in xhtmls:
                try:
                    raw = zf.read(name).decode("utf-8", errors="ignore")
                except Exception:
                    continue
                parser = RubyXHTMLParser()
                try:
                    parser.feed(raw)
                except Exception:
                    continue

                current_run: list[tuple[str, str, int, list[str], list[str]]] = []
                for para in parser.paragraphs:
                    para_sents = list(split_paragraph_into_sentences(para))
                    if not para_sents:
                        if len(current_run) >= 2:
                            passage_runs.append(current_run)
                        current_run = []
                        continue
                    for s_idx, sent_tokens in enumerate(para_sents):
                        built = build_hybrid_kana(sent_tokens, tokenizer, author_overrides)
                        if built is None:
                            if len(current_run) >= 2:
                                passage_runs.append(current_run)
                            current_run = []
                            continue
                        plain, kana, ruby_cnt, ruby_words = built
                        name_words = extract_name_words(plain, tokenizer)
                        for w in author_overrides:
                            if w in plain and w not in name_words:
                                name_words.append(w)
                        for w in extract_unusual_readings(ruby_words, kana, tokenizer):
                            if w not in name_words:
                                name_words.append(w)

                        #don't mash back-to-back dialogue paragraphs from different speakers into one passage
                        if (
                            s_idx == 0
                            and current_run
                            and current_run[-1][0].endswith("」")
                            and plain.startswith("「")
                        ):
                            if len(current_run) >= 2:
                                passage_runs.append(current_run)
                            current_run = []
                        current_run.append((plain, kana, ruby_cnt, ruby_words, name_words))

                        if plain in local_seen or len(results) >= max_per_book * 3:
                            continue
                        local_seen.add(plain)
                        cat, diff = classify_sentence(plain, kana, ruby_cnt, group, name_words)
                        entry = {
                            "category": cat,
                            "text": plain,
                            "kana": kana,
                            "difficulty": diff,
                            "source": source_label,
                        }
                        if ruby_words:
                            entry["rubyWords"] = ruby_words
                        if name_words:
                            entry["nameWords"] = name_words
                        results.append(entry)
                if len(current_run) >= 2:
                    passage_runs.append(current_run)
                if len(results) >= max_per_book * 3 and len(passage_runs) >= 12:
                    break
    except Exception:
        return [], []

    #cap & shuffle per book
    if len(results) > max_per_book:
        rng = random.Random(hash(str(epub_path)) & 0xFFFFFFFF)
        rng.shuffle(results)
        results = results[:max_per_book]
    passages = build_passages_from_runs(passage_runs, group, source_label, str(epub_path), max_passages=4)
    return results, passages


def extract_wiki_sentences(wiki_path: Path, tokenizer, max_per_article: int = 14) -> tuple[list[dict], list[dict]]:
    """extracts clean sentences and 140-240 char passages from wiki-extracts.json."""
    if not wiki_path.exists():
        return [], []
    raw_map = json.loads(wiki_path.read_text(encoding="utf-8"))
    out: list[dict] = []
    passages_out: list[dict] = []
    for title, text in raw_map.items():
        source_label = f"Wikipedia『{title}』"
        article_items: list[dict] = []
        para_runs: list[list[tuple[str, str, int, list[str], list[str]]]] = []
        local_seen: set[str] = set()
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("=") or len(line) < 20:
                continue
            #strip citations
            line = re.sub(r"\[[^\]]+\]", "", line)
            #strip more parenthetical glosses and nonsense like 英語: 
            #omg parsing is so difficult and troublesome
            line = re.sub(r"（[^）]*[A-Za-z0-9][^）]*）", "", line)
            line = line.replace("\u3000", "").replace(" ", "")
            current_run: list[tuple[str, str, int, list[str], list[str]]] = []
            for sent in re.split(r"(?<=[。！？])", line):
                sent = sent.strip()
                if not sent:
                    continue
                built = build_hybrid_kana([(sent, None)], tokenizer)
                if built is None:
                    if len(current_run) >= 2:
                        para_runs.append(current_run)
                    current_run = []
                    continue
                plain, kana, ruby_cnt, ruby_words = built
                name_words = extract_name_words(plain, tokenizer)
                current_run.append((plain, kana, ruby_cnt, ruby_words, name_words))
                if plain in local_seen:
                    continue
                local_seen.add(plain)
                cat, diff = classify_sentence(plain, kana, ruby_cnt, "science_math", name_words)
                entry = {
                    "category": cat,
                    "text": plain,
                    "kana": kana,
                    "difficulty": diff,
                    "source": source_label,
                }
                if ruby_words:
                    entry["rubyWords"] = ruby_words
                if name_words:
                    entry["nameWords"] = name_words
                article_items.append(entry)
            if len(current_run) >= 2:
                para_runs.append(current_run)
        if len(article_items) > max_per_article:
            rng = random.Random(hash(title) & 0xFFFFFFFF)
            rng.shuffle(article_items)
            article_items = article_items[:max_per_article]
        out.extend(article_items)
        passages_out.extend(build_passages_from_runs(para_runs, "science_math", source_label, title, max_passages=3))
    return out, passages_out


def main():
    ap = argparse.ArgumentParser(description="Extract verified Japanese typing packs from EPUBs + Wikipedia.")
    ap.add_argument("--source", default=r"G:\My Drive\日本語本", help="Root folder containing EPUBs")
    ap.add_argument("--out", default="public/packs", help="Output directory for JSON packs")
    ap.add_argument("--max-books", type=int, default=420, help="Max number of distinct EPUB books/authors to scan")
    ap.add_argument("--per-book", type=int, default=18, help="Max sentences extracted per book/author")
    ap.add_argument("--per-book-cat", type=int, default=5, help="Max sentences per category from any single book/author")
    args = ap.parse_args()

    source_dir = Path(args.source)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    if not source_dir.exists():
        print(f"ERROR: Source directory not accessible: {source_dir}", file=sys.stderr)
        sys.exit(1)

    print("Initializing SudachiPy (sudachidict_core)...", flush=True)
    tokenizer = Dictionary(dict="core").tokenizer()

    builtin_texts = load_builtin_texts(Path("src/data/sentences.ts"))
    print(f"Loaded {len(builtin_texts)} built-in sentences for deduplication.", flush=True)

    books = discover_books(source_dir, args.max_books)
    print(f"Selected {len(books)} distinct authors/books (round-robin interleaved).", flush=True)

    packs: dict[str, list[dict]] = {cat: [] for cat in TARGET_COUNTS}
    global_seen = set(builtin_texts)
    books_used = 0

    wiki_items, wiki_passages = extract_wiki_sentences(
        Path(__file__).resolve().parent / "wiki-extracts.json", tokenizer, max_per_article=14
    )
    wiki_added = 0
    for item in wiki_items + wiki_passages:
        cat = item["category"]
        if len(packs[cat]) >= TARGET_COUNTS[cat]:
            continue
        if item["text"] in global_seen:
            continue
        global_seen.add(item["text"])
        packs[cat].append(item)
        wiki_added += 1
    print(f"Added {wiki_added} verified Japanese Wikipedia items (incl. {len(packs['long'])} passages).", flush=True)

    domain_counts: dict[str, int] = {}
    for idx, (epub_path, group) in enumerate(books, 1):
        if all(len(packs[c]) >= TARGET_COUNTS[c] for c in TARGET_COUNTS):
            break

        extracted, book_passages = extract_book_sentences(epub_path, group, source_dir, tokenizer, args.per_book * 2)
        added_from_book = 0
        cat_added_from_book: dict[str, int] = {}
        for item in extracted:
            if added_from_book >= args.per_book:
                break
            cat = item["category"]
            if cat == "advanced":
                same_diff_cnt = sum(1 for x in packs[cat] if x["difficulty"] == item["difficulty"])
                if same_diff_cnt >= 400:
                    continue
            elif len(packs[cat]) >= TARGET_COUNTS[cat]:
                continue
            if cat_added_from_book.get(cat, 0) >= args.per_book_cat:
                continue
            if item["text"] in global_seen:
                continue
            global_seen.add(item["text"])
            packs[cat].append(item)
            cat_added_from_book[cat] = cat_added_from_book.get(cat, 0) + 1
            added_from_book += 1

        for p_item in book_passages:
            if len(packs["long"]) >= TARGET_COUNTS["long"]:
                break
            if cat_added_from_book.get("long", 0) >= 3:
                break
            if p_item["text"] in global_seen:
                continue
            global_seen.add(p_item["text"])
            packs["long"].append(p_item)
            cat_added_from_book["long"] = cat_added_from_book.get("long", 0) + 1
            added_from_book += 1

        if added_from_book > 0:
            books_used += 1
            domain_counts[group] = domain_counts.get(group, 0) + added_from_book
        if idx % 20 == 0 or idx == len(books):
            counts_str = ", ".join(f"{c}:{len(v)}" for c, v in packs.items())
            print(f"  [{idx}/{len(books)}] books_used={books_used} | {counts_str}", flush=True)

    prefixes = {
        "everyday": "pk-ev",
        "popular": "pk-po",
        "literature": "pk-lt",
        "advanced": "pk-ad",
        "long": "pk-lg",
        "esoteric": "pk-es",
    }

    #keep advanced lv.4 vs lv.5 roughly balanced
    adv_lv5 = [x for x in packs["advanced"] if x["difficulty"] == 5]
    adv_lv4 = [x for x in packs["advanced"] if x["difficulty"] == 4]
    lv4_cap = max(len(adv_lv5), min(len(adv_lv4), int(len(adv_lv5) * 1.2) if adv_lv5 else 200))
    if len(adv_lv4) > lv4_cap:
        random.Random(2026).shuffle(adv_lv4)
        packs["advanced"] = adv_lv4[:lv4_cap] + adv_lv5

    rng_shuffle = random.Random(2026)
    counts = {}
    total = 0
    for cat, items in packs.items():
        rng_shuffle.shuffle(items)
        numbered = []
        for i, item in enumerate(items, 1):
            out_item = {
                "id": f"{prefixes[cat]}-{i:04d}",
                "category": cat,
                "text": item["text"],
                "kana": item["kana"],
                "difficulty": item["difficulty"],
                "source": item["source"],
            }
            if item.get("rubyWords"):
                out_item["rubyWords"] = item["rubyWords"]
            if item.get("nameWords"):
                out_item["nameWords"] = item["nameWords"]
            numbered.append(out_item)
        #hand-made lines (e.g. skill lists) kept in a gitignored file so a re-extract doesn't drop them
        seen_texts = {x["text"] for x in numbered}
        for extra in EXTRA_SENTENCES:
            if extra.get("category") == cat and extra["text"] not in seen_texts:
                numbered.append(extra)
        pack_path = out_dir / f"{cat}.json"
        pack_path.write_text(
            json.dumps(numbered, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        counts[cat] = len(numbered)
        total += len(numbered)

    manifest = {
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
        "total": total,
        "counts": counts,
        "books": books_used,
    }
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    print(f"\nDONE! Generated {total} sentences from {books_used} books + Wikipedia ({wiki_added}) into {out_dir}")
    print("Domain sentence counts (EPUBs):", domain_counts)
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
