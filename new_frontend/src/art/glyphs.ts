// Each mark fits in a nine-pixel field. Sparse pixels are glints, never a
// text glyph, so the same artwork survives on cloth, a map pin and a doormat.
const sky = [
  // 日、月、星、行星、彗星、云
  '....y.... .y..y..y. ...www... ..wwwww.. yywwywwyy ..wwwww.. ...www... .y..y..y. ....y....',
  '...www... .www..... .ww...y.. ww...yyy. ww....y.. ww......w .ww....ww .wwy..wy. ...yyyy..',
  '....w.... ....w.... ...www... yyyywyyyy .yywwwyy. ..ywwyy.. ..yyyyy.. .yy...yy. .y.....y.',
  '......... ....ww... ..wwwww.y .wwwwwyyy .wwwyyywy .yyywwwwy yy.wwwwy. ...yyyy.. .........',
  '.......yy ......yy. ....y.yy. .....yy.. .ww.w..y. wwww.yy.. wwww....y .yy...... .........',
  '...wwww.. ..wwwww.. .wwwwwww. wwwwwwwww yyyyyyyyy ......... ..g..g... .gg.gg.g. .........',
  // 雪、闪电、虹、火、山、风车
  '..g.w.g.. ...gwg... w...w...w .w..w..w. ..wwwww.. .w..w..w. w...w...w ...gwg... ..g.w.g..',
  '.....yyy. ....yyy.. ...ywy... ..ywy.... .yyyyyyy. ....ywy.. ...ywy... ..yy..... .y.......',
  '...rrr... .rrrrrrr. rr.yyy.rr r.yy.yy.r .ygwwwgy. ygww.wwgy yg.....gy ......... wwww.wwww',
  '....y.... ...yy.... ..yyy..r. .ryyyy.yr .ryyyryyr ryyywwyyr ryywwwyyr .yywwwyy. ..yyyyy..',
  '....w.... ...www... ...www... ..ww.ww.. ..w...wy. .gg.y.gg. .g.ggg.g. ggggggggg yyyyyyyyy',
  '.ww..y... .www.yy.. ..ww.yyy. ...w.yyyy ....r.... yyyy.w... .yyy.ww.. ..yy.www. ...y..ww.',
]
const garden = [
  // 新芽、叶、梅花、郁金香、松、蘑菇
  '......ggg .....ggwg gg..ggwg. gwg.ggg.. .gggg.... ...g..... ...g..... ...g..... .yyyyy...',
  '.......gg ...gggggg ..ggggwgg .ggggwggg .gggwggg. ..gwggg.. ..gggg... .gg...... g........',
  '...rrr... ..rrrrr.. rr.rrr.rr rrrwywrrr .rryyyrr. ..rwywr.. .rrrrrrr. .rrr.rrr. ..r...r..',
  '.r..r..r. .rr.rrrr. .rwwwrrr. .rrrwrrr. ..rrrrr.. ....g...g gg..g..gg .ggggggg. ....g....',
  '....g.... ...gwg... ..ggggg.. ...ggg... ..ggwgg.. .ggggggg. ..ggggg.. ggggggggg ....y....',
  '...rrr... .rwrrrrr. .rrrwwrr. rrrrwwrwr rwwrrrrrr yyyyyyyyy ...wwy... ...wwy... ..wwwyy..',
  // 竹、莲、蒲公英、麦、樱桃、萝卜
  '...g..g.. .ggg..ggg ...w..g.. ..gg.gg.. gg.g..w.. ...w..g.g .ggg..gg. ...g..g.. .yyyyyyy.',
  '....r.... .r.rrr.r. .rrrrrrr. r.www.r.r rrwwwrrrr ..ryyyr.. ...ggg... ggggggggg .gg...gg.',
  '...www... .wwwwww.g .wwywww.. .wwwww... ...w....w ...g..... ...g.gg.. ...gg.... ...g.....',
  '....y.... .y..yy... .yy.yy.y. ..yy.yy.. yy..y.... .yy.y.yy. ...yyy... ....y.... ....y....',
  '....gggg. ...gg..gg ...g.g... ..g...g.. .rrr..g.. rwrr.rrr. rrrr.rwrr .rr..rrrr ......rr.',
  '.....g.g. .....gggg ...yygg.. ..yyyyy.. .yyryyy.. .yyyyy... yyryy.... yyy...... y........',
]
const friends = [
  // 猫、兔、狐、熊、猫头鹰、蝴蝶
  'w.......w ww.....ww wwwwwwwww wwwwwwwww w.dwwwd.w w.dwwwd.w .wwwrwww. ..wwwww.. ...yyy...',
  '.ww...ww. .wr...rw. .ww...ww. .wwwwwww. wwwwwwwww wwdwwwdww wwwrrrwww .wwwwwww. ..yyyyy..',
  'y.......y yy.....yy ywy...ywy yyyyyyyyy yyydydyyy .wyyyyyw. .wwwdwww. ..wwwww.. ....w....',
  '.yy...yy. yyyy.yyyy .yyyyyyy. yyyyyyyyy yydyyydyy yyywwwyyy yywwdwwyy .yywwwyy. ..yyyyy..',
  'y.......y yyy...yyy yyyyyyyyy ywwwywwwy ywdwywdwy .wwwywww. ..yyryy.. ..ywywy.. ...yyy...',
  'rr.....rr rrr.w.rrr rwr.w.rwr .rrwwwrr. ..yywyy.. .yyywyyy. .yw.w.wy. .yy...yy. .........',
  // 鱼、鸟、鲸、爪印、龟、鸭
  '...y..... ..yy..... .wwwww..y wwwwwwwyy wwdwwwwyy wwwwwwwyy .yyyyy..y ...y..... .........',
  '....www.. ...wwdww. ...wwwwwy w..wwww.. wwgggww.. .wggwww.. ..wwww... ...y.y... ..yy.yy..',
  '...ww.... ....w...g .ggggg.gg gggggggg. gdgggggg. ggggggg.. .wwwww... ..ww..... .........',
  '..ww.ww.. ..ww.ww.. w.......w ww..y..ww ...yyy... ..yyyyy.. .yyyyyyy. .yyy.yyy. .........',
  '......... ..g..g... .gggggg.. .ggyygg.g ggygggygg .ggyygg.. .gggggg.. ..g..g... .........',
  '....yyy.. ...yyydy. ...yyyyyr y..yyyy.. yyyywwyy. yyywwwyyy .yyyyyyy. ..yyyyy.. ggggggggg',
]
const crafts = [
  // 书、羽毛笔、墨水瓶、望远镜、沙漏、信
  '......... www...www wwww.wwww wwwwywwww ww.wyw.ww wwwwywwww wwwwywwww .yyywyyy. ....y....',
  '......www ....wwwww ...wwwwy. ..wwwyw.. ..wwywww. ..wyww... .wyww.... .y....... y........',
  '......www .....www. ....y.ww. ..yy.y... .yyyyyy.. ..wwww... .wggggw.. .wgwwgw.. .wwwwww..',
  '......yy. .....ywy. ....ywwyy ...ywyy.y .yywy.... yy.yy.... .y.y.y... ..y..y... .y....y..',
  '.yyyyyyy. ..wwwww.. ..w.y.w.. ...wyw... ....y.... ...wyw... ..wyyyw.. ..wyyyw.. .yyyyyyy.',
  '......... yyyyyyyyy wwwwwwwww wywwwwwyw wwywwwyww wwwyyywww wwwwwwwww yyyyyyyyy .........',
  // 钟、钥匙、宝石、灯笼、铃铛、王冠
  '...yyy... .yy.wwwy. .y..w..y. y...w...y y...www.y y.......y .y.....y. .yy...yy. ...yyy...',
  '.....yyy. ....yy.yy ....y...y ....yy.yy ...yyyyy. ..yy..... .yyy..... yy.y..... .y.......',
  '..wwwww.. .wggwggw. wgggwgggw wwwwwwwww .wgwgwgw. ..wgwgw.. ...wgw... ....w.... .........',
  '...yyy... ..yyyyy.. .rrrwrrr. rrwrwrwrr rrwrwrwrr .rrrwrrr. ..yyyyy.. ....y.... ...rrr...',
  '....y.... ...yyy... ..yywyy.. ..ywyyy.. ..yyyyy.. .yyyyyyy. yyyyyyyyy ......... ...ww....',
  '....w.... w..yyy..w yy.yyy.yy yyyyryyyy .yyyyyyy. .ywywywy. .yyyyyyy. ......... .yyyyyyy.',
]
const pantry = [
  // 茶、壶、蛋糕、糖果、牛角包、冰淇淋
  '..w.w.... .w.w..... ......... wwwwwww.. wgggggwy. wwwwwww.y .wwwwwyy. ..yyy.... yyyyyyyyy',
  '....y.... ...yyy... .wwwwwww. y.wwwww.. ywwwwwwwy ywwywywwy .wwywyww. ..yyyyy.. .........',
  '....r.... ...rrr... .wwwwwww. wwwwwwwww .yyyyyyy. .rrr.rrr. .yyyyyyy. wwwwwwwww .........',
  '......... w.......w ww.rrr.ww wwrwwrrww .wrrwrrw. wwrwwrrww ww.rrr.ww w.......w .........',
  '......... ...yyy... .yywywyy. yyywywyyy yy.yyy.yy yy.....yy .y.....y. ......... .........',
  '...rrr... ..rrwww.. .wwwrrrw. .rrrwwrr. wwwwwwwww ..ywywy.. ..yywy... ...yy.... ...y.....',
  // 苹果、梨、柠檬、蘑菇屋、面包、葡萄
  '....ygg.. ....yg... .rrr.rrr. rwrrrrrrr rwrrrrrrr rrrrrrrrr .rrrrrrr. .rrr.rrr. .........',
  '....yggg. ...yyy... ...yyy... ..yyyyy.. .ywyyyyy. yywyyyyyy yyyyyyyyy .yyyyyyy. ...yyy...',
  '.......yy ....yyyy. ...ywwyyy ..ywwyyyy .yywyyyy. yyyyyyy.. yyyyyy... .yyy..... y........',
  '....r.... ..rrrrr.. .rrwrrrr. rrrrrrwrr yyyyyyyyy .wwwwwww. .wggwwyw. .wggwwyw. yyyyyyyyy',
  '......... .yyyyyyy. ywwwwwwwy ywwwwwwwy .ywwwwwy. .ywwwwwy. .ywwwwwy. .yyyyyyy. .........',
  '..gg.ggg. ....g.... .rr..rr.. .rr..rr.. ...rr..rr ...rr..rr ..rr.rr.. ..rr.rr.. ....rr...',
]
const workshop = [
  // 调色板、音符、相机、天平、磁铁、齿轮
  '...www... .wwwwwww. .wrwwwgw. wwwwwwwww wyywwdwdw wwwwwddd. .wggww... .wwwww... ...ww....',
  '......yyy ...yyyyyy ...yy...y ...yy...y ...yy...y .yyyy..yy ywwyy.ywy yyyy..yyy .yy......',
  '...yyy... ..yyyyy.. wwwwwwwww wrwwwwwyw wwwgggwww wwgwwwgww wwwgggwww wwwwwwwww yyyyyyyyy',
  '....y.... .yyyyyyy. .w..y..w. www.y.www w.w.y.w.w www.y.www .y..y..y. ....y.... ..yyyyy..',
  'ww.....ww ww.....ww rr.....gg rr.....gg rr.....gg rr.....gg .rr...gg. ..rrrgg.. ...rrr...',
  '...yyy... .y.yyy.y. .yyyyyyy. yyy...yyy yyy.w.yyy yyy...yyy .yyyyyyy. .y.yyy.y. ...yyy...',
  // 药瓶、机器人、帆船、纸飞机、风筝、锤
  '..wwwww.. ...w.w... ...w.w... ..w...w.. ..wgggw.. .wgwwggw. .wgggggw. wgggggggw wwwwwwwww',
  '....r.... ....y.... .wwwwwww. .wdddddw. ywdgwgdwy ywdgwgdwy .wwwwwww. ...yyy... ..wwwww..',
  '....w.... ...wwy... ..wwwyy.. .wwwwyyy. wwwwwyyyy ....y.... yyyyyyyyy .yyyyyyy. ggggggggg',
  '........w ......www ....wwww. ..wwwwwy. wwwww.yy. ..ww.yy.. ...wyy... ...wy.... ...y.....',
  '....y.... ..yywyy.. .yyywyyy. yyyywyyyy .rrrwrrr. ..rrwrr.. ....y.... ..yy..... ....yy...',
  '...www... ..wwwww.. ...wywww. ...yy.ww. ..yy..... .yy...... yy....... y........ .........',
]
export const glyphs = [...sky, ...garden, ...friends, ...crafts, ...pantry, ...workshop].map((row) =>
  row.split(' '),
)
