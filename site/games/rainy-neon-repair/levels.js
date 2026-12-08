// 店（面）のデータ。4地区×4店＝16店。
// 列は左から1〜6。各列は「底から上へ」の色の並び（大文字=電球、小文字=錆付き）。
// need：看板の修理に要る色ごとの消去数。limit：使える組の数。fallMs：1行の自然落下（ミリ秒）。
// medals：メダルの条件（自動の探索で達成できる手順を見つけたものだけ。tests で再生して確かめる）。
// first：最初の組（上から下）。省略時は袋から配る。seed：袋の並び（同じなら毎回同じ）。
// guide：その店で一度だけ出す案内（cycle=入れ替え／chain=2連鎖／diagonal=斜め／rust=錆／violet=紫）。
// 数値の調整はこのファイルだけで行う（自動プレイの表を見て直す）。
export const DISTRICTS = [
  { id: 1, name: '商店街', glow: '#ff3b4e' },
  { id: 2, name: '市場', glow: '#27e3e0' },
  { id: 3, name: '劇場通り', glow: '#c45bff' },
  { id: 4, name: '中央街', glow: '#ffd23a' },
];

const S = (id, district, shop, sign, cols, need, limit, fallMs, extra = {}) => ({
  id, district, shop, sign, cols, need, limit, fallMs,
  colors: id >= 9 ? 'RBGYP' : 'RBGY', seed: 1000 + id, ...extra,
});

export const STAGES = [
  S(1, 1, '喫茶店', 'cafe', ['R', 'R', '', '', '', ''], { R: 3 }, 8, 1000, {
    first: 'RBY', guide: 'cycle', medals: { left: 7 },
    letter: '灯りが戻ったら、いちばんに珈琲を淹れますね。— 喫茶店の店主' }),
  S(2, 1, '花屋', 'flower', ['B', 'B', 'RB', 'R', '', ''], { R: 6, B: 6 }, 12, 800, {
    first: 'YGR', guide: 'chain', medals: { left: 6, chain: 3 },
    letter: '雨の日の花は、灯りの下でいちばんきれいに見えるんです。— 花屋の店主' }),
  S(3, 1, '書店', 'book', ['B', 'RB', 'GY', 'G', 'Y', ''], { B: 6, G: 6 }, 12, 780, {
    first: 'GRB', guide: 'diagonal', medals: { left: 6, chain: 3 },
    letter: '雨宿りの客が、また本を開いてくれるでしょう。— 書店の店主' }),
  S(4, 1, 'バス停', 'bus', ['RBG', 'BG', 'YR', 'G', '', 'BY'], { R: 9, Y: 6 }, 15, 760, {
    medals: { left: 5, chain: 3 },
    letter: '最終バスを待つ人が、もう暗がりで震えずにすみます。— バス停の係員' }),
  S(5, 2, '市場', 'market', ['RB', 'GY', 'BR', 'YG', 'R', ''], { G: 9, Y: 9 }, 16, 720, {
    medals: { left: 6, chain: 3 },
    letter: '果物の色が戻った。これで値札も読めるよ。— 八百屋のおかみ' }),
  S(6, 2, '金物屋', 'tools', ['Br', 'RG', 'YB', 'GY', '', 'R'], { R: 9, B: 9 }, 15, 700, {
    medals: { left: 5, chain: 3 },
    guide: 'rust', letter: '錆びた電球まで直すとは、いい腕だ。— 金物屋の親方' }),
  S(7, 2, '時計店', 'clock', ['BG', 'rB', 'YG', 'GR', 'B', ''], { B: 9, G: 9 }, 14, 680, {
    medals: { left: 5, chain: 3 },
    letter: '止まっていた針が、灯りといっしょに動き出しました。— 時計店の主人' }),
  S(8, 2, 'パン屋', 'bread', ['RB', 'Gy', 'BG', 'RY', 'G', 'R'], { R: 12, Y: 9 }, 18, 660, {
    medals: { left: 6, chain: 3 },
    letter: '明日の朝いちばんのパンは、あなたの分を取っておきます。— パン屋の娘' }),
  S(9, 3, '劇場', 'theater', ['RY', 'GBr', 'PY', 'BR', 'G', 'P'], { P: 9, B: 9 }, 20, 620, {
    medals: { left: 6, chain: 4 },
    guide: 'violet', letter: '幕が上がる。今夜の主役は、あなたの灯りだ。— 劇場の支配人' }),
  S(10, 3, '写真館', 'camera', ['BP', 'GY', 'Rb', 'PG', 'Y', 'R'], { R: 9, P: 12 }, 25, 610, {
    medals: { left: 6, chain: 4 },
    letter: 'この通りの今夜を、一枚残しておきましょう。— 写真館の主人' }),
  S(11, 3, '玩具屋', 'toy', ['GrB', 'YP', 'BG', 'RY', 'PB', 'G'], { G: 12, Y: 12 }, 25, 600, {
    medals: { left: 8, chain: 4 },
    letter: 'ショーウィンドウのロボットが、また目を光らせてる！— 玩具屋の店番' }),
  S(12, 3, '楽器店', 'music', ['PB', 'RG', 'Yp', 'BR', 'GY', 'P'], { B: 12, P: 12 }, 24, 580, {
    medals: { left: 7, chain: 4 },
    letter: '灯りが戻った夜は、決まって誰かが一曲弾いていくんです。— 楽器店の主人' }),
  S(13, 4, '映画館', 'film', ['RBY', 'GrP', 'BG', 'RP', 'YB', 'G'], { R: 12, P: 12, B: 6 }, 24, 550, {
    medals: { left: 6, chain: 4 },
    guide: 'three', letter: '最終上映、満席です。看板が見えたからでしょうね。— 映画館の映写技師' }),
  S(14, 4, '路面電車', 'tram', ['BRg', 'YP', 'RYB', 'PG', 'RB', 'Y'], { Y: 12, G: 12, B: 6 }, 25, 530, {
    medals: { left: 7, chain: 4 },
    letter: '電停の灯りが戻って、終電の運転士が手を振っていきました。— 電停の係員' }),
  S(15, 4, '街角ホテル', 'hotel', ['PGY', 'RbG', 'YR', 'BP', 'GR', 'PB'], { P: 12, R: 12, G: 9 }, 22, 510, {
    medals: { left: 6, chain: 4 },
    letter: '旅の人が、灯りを目印に迷わず着けるようになりました。— ホテルの支配人' }),
  S(16, 4, '中央広場', 'fountain', ['RYb', 'BGP', 'PRY', 'GB', 'RPG', 'YB'], { R: 12, B: 12, P: 12 }, 22, 500, {
    medals: { left: 6, chain: 4 },
    letter: '噴水に街じゅうの灯りが映っています。ありがとう、修理屋さん。— 街のみんなより' }),
];
