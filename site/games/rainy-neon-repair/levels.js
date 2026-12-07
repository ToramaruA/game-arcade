// 店（面）のデータ。試作では第1地区の最初の3店だけを遊べる。
// 列は左から1〜6。各列は「底から上へ」の色の並び（大文字=電球、小文字=錆付き）。
// need：看板の修理に要る色ごとの消去数。limit：使える組の数。fallMs：1行の自然落下（ミリ秒）。
// medals：メダルの条件（自動プレイで達成できる手順を見つけたものだけ。tests で再生して確かめる）。
// first：最初の組（上から下）。省略時は袋から配る。seed：袋の並び（同じなら毎回同じ）。
export const DISTRICTS = [
  { id: 1, name: '商店街' },
];

export const STAGES = [
  {
    id: 1, district: 1, shop: '喫茶店', sign: 'cafe', cols: ['R', 'R', '', '', '', ''],
    need: { R: 3 }, limit: 8, fallMs: 1000, first: 'RBY', colors: 'RBGY', seed: 1001,
    letter: '灯りが戻ったら、いちばんに珈琲を淹れますね。— 喫茶店の店主',
    guide: 'cycle', medals: { left: 7 },
  },
  {
    id: 2, district: 1, shop: '花屋', sign: 'flower', cols: ['B', 'B', 'RB', 'R', '', ''],
    need: { R: 6, B: 6 }, limit: 12, fallMs: 800, first: 'YGR', colors: 'RBGY', seed: 1002,
    letter: '雨の日の花は、灯りの下でいちばんきれいに見えるんです。— 花屋の店主',
    guide: 'chain', medals: { left: 6, chain: 3 },
  },
  {
    id: 3, district: 1, shop: '書店', sign: 'book', cols: ['B', 'RB', 'GY', 'G', 'Y', ''],
    need: { B: 6, G: 6 }, limit: 12, fallMs: 780, first: 'GRB', colors: 'RBGY', seed: 1003,
    letter: '雨宿りの客が、また本を開いてくれるでしょう。— 書店の店主',
    guide: 'diagonal', medals: { left: 6, chain: 3 },
  },
];
