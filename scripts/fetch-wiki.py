#!/usr/bin/env python3
"""script to fetch ja.wikipedia.org extracts into scripts/wiki-extracts.json for extract-corpus.py."""

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

#articles for arts, STEM, popular culture etc
WIKI_ARTICLES = [

    "数学", "素数", "量子力学", "相対性理論", "アルゴリズム", "人工知能", "DNA", "宇宙論", "統計学",
  
    "音楽", "交響曲", "ジャズ", "J-POP", "オーケストラ", "ロック (音楽)", "ピアノ", "作曲",
  
    "日本のアニメ", "映画", "テレビドラマ", "コンピュータゲーム", "漫画", "特撮", "歌舞伎", "落語",
   
    "金融政策", "憲法", "気候変動", "日本料理", "ラーメン", "野球", "サッカー", "建築",
 
    "線型代数学", "行列", "順列", "補題", "微分積分学", "確率論", "群論", "位相空間",
    "有機化学", "化学結合", "酸化還元反応", "触媒", "周期表", "化学平衡", "高分子",
    "電磁気学", "熱力学", "半導体", "計算複雑性理論",

    "哲学", "イマヌエル・カント", "フリードリヒ・ニーチェ", "ルネ・デカルト",
    "プラトン", "アリストテレス", "ゲオルク・ヴィルヘルム・フリードリヒ・ヘーゲル",
    "マルティン・ハイデッガー", "ジャン＝ポール・サルトル", "バールーフ・デ・スピノザ",
    "西田幾多郎", "実存主義", "認識論", "倫理学", "現象学", "功利主義", "ストア派", "論理学",
   
    "神経科学", "海馬 (脳)", "シナプス", "大脳皮質", "扁桃体", "記憶", "神経伝達物質",

    "歯学", "親知らず", "乳歯", "う蝕", "歯周病", "エナメル質", "歯科矯正学",

    "言語学", "音声学", "音韻論", "形態論", "統語論", "意味論", "語用論",
 
    "オペレーティングシステム", "データベース", "暗号理論", "コンパイラ", "情報理論", "コンピュータネットワーク",

    "歴史学", "第一次世界大戦", "第二次世界大戦", "冷戦", "産業革命",
    "フランス革命", "ルネサンス", "ローマ帝国", "明治維新", "戦国時代 (日本)",
]

USER_AGENT = "SumiuchiTyping/1.0 (https://example.org/sumiuchi; educational)"


def fetch_one(title: str) -> tuple[str, str]:
    params = urllib.parse.urlencode({
        "action": "query",
        "prop": "extracts",
        "explaintext": "1",
        "exsectionformat": "plain",
        "redirects": "1",
        "format": "json",
        "titles": title,
    })
    url = f"https://ja.wikipedia.org/w/api.php?{params}"
    for attempt in range(5):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            pages = data.get("query", {}).get("pages", {})
            for page in pages.values():
                t = page.get("title")
                extract = page.get("extract", "")
                if t and extract:
                    return t, extract
            return title, ""
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 4:
                ra = e.headers.get("Retry-After")
                wait = float(ra) if ra and ra.isdigit() else 2.5 * (attempt + 1)
                time.sleep(wait)
                continue
            return title, ""
    return title, ""


def main():
    out_path = Path(__file__).resolve().parent / "wiki-extracts.json"
    all_extracts: dict[str, str] = {}
    if out_path.exists():
        try:
            all_extracts = json.loads(out_path.read_text(encoding="utf-8"))
        except Exception:
            all_extracts = {}

    for title in WIKI_ARTICLES:
        if title in all_extracts:
            continue
        t, extract = fetch_one(title)
        if extract:
            all_extracts[t] = extract
            out_path.write_text(json.dumps(all_extracts, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"Fetched: {t} ({len(extract)} chars)", flush=True)
        time.sleep(0.8)

    print(f"Saved {len(all_extracts)} Wikipedia articles to {out_path}")


if __name__ == "__main__":
    main()
