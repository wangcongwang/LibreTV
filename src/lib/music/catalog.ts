import type { Playlist, Track } from './types';
import { ANDROID_EXTRA_TRACKS } from './android-extra';

/**
 * 精选曲库（离线兜底 + 默认曲库）。
 *
 * 在线音源（GD 音乐台 / iTunes 试听）不可用时，听歌页依然有一份丰富的可浏览曲库：
 * 这里存歌名/歌手/专辑/时长，播放时按名称现搜取流，音源恢复后自动变回真实音频。
 */

const track = (
  name: string,
  artist: string,
  album: string,
  duration: number,
  picId?: string
): Track => ({
  id: '',
  name,
  artist,
  album,
  duration,
  picId,
  source: 'netease',
});

/** 在线曲目：直接带网易云 ID，点开即取流，不依赖名称二次搜索 */
const online = (
  id: string,
  name: string,
  artist: string,
  album: string,
  duration: number,
  cover?: string
): Track => ({
  id,
  name,
  artist,
  album,
  duration,
  cover,
  source: 'netease',
});

const RAW_TRACKS: Track[] = [
  // === 热门经典与流行精选 ===
  track('起风了', '买辣椒也用券', '起风了', 281, '109951163699673355'),
  track('海阔天空', 'Beyond', '乐与怒', 325, '109951163984013003'),
  track('晴天', '周杰伦', '叶惠美', 269, '109951172952456016'),
  track('后来', '刘若英', '我等你', 341, '109951163351825356'),
  track('夜空中最亮的星', '逃跑计划', '世界', 252, '109951168111472442'),
  track('平凡之路', '朴树', '猎户星座', 300, '18885211718782327'),
  track('成都', '赵雷', '无法长大', 328, '109951174184968965'),
  track('光年之外', 'G.E.M. 邓紫棋', '光年之外', 235, '18587244069235039'),
  track('红豆', '王菲', '唱游', 276, '109951171530948990'),
  track('晚安', '颜人中', '晚安', 222, '109951170473693123'),
  track('富士山下', '陈奕迅', "What's Going On...?", 259, '109951171844247587'),
  track('突然好想你', '五月天', '后青春期的诗', 356, '109951168163397768'),
  track('稻香', '周杰伦', '魔杰座', 223, '109951172952453654'),
  track('演员', '薛之谦', '绅士', 261, '109951168707343730'),
  track('消愁', '毛不易', '平凡的一天', 286, '109951163350929740'),
  track('慢慢喜欢你', '莫文蔚', '我们在中场相遇', 242, '109951165958895028'),
  track('匆匆那年', '王菲', '匆匆那年', 235, '2542070884980240'),
  track('画心', '张靓颖', '画心', 272, '18923694625814745'),
  track('好久不见', '陈奕迅', '认了吧', 250, '109951174340131099'),
  track('一生所爱', '卢冠廷', '齐天周大圣之西游双记', 305, '109951171875226384'),
  track('海底', '一支榴莲', '海底', 255, '109951164799337803'),
  track('云烟成雨', '房东的猫', '云烟成雨', 262, '109951163046050093'),
  track('漠河舞厅', '柳爽', '漠河舞厅', 311, '109951165029361219'),
  track('孤勇者', '陈奕迅', '孤勇者', 256, '109951171836610847'),
  track('如果当时', '许嵩', '自定义', 264, '109951172899966259'),
  track('雨爱', '杨丞琳', 'Rainie & Love', 258, '109951172020385959'),

  // === 周杰伦 ===
  track('七里香', '周杰伦', '七里香', 299),
  track('青花瓷', '周杰伦', '我很忙', 239),
  track('夜曲', '周杰伦', '十一月的萧邦', 226),
  track('告白气球', '周杰伦', '周杰伦的床边故事', 215),
  track('搁浅', '周杰伦', '七里香', 240),
  track('简单爱', '周杰伦', '范特西', 270),
  track('以父之名', '周杰伦', '叶惠美', 342),
  track('兰亭序', '周杰伦', '魔杰座', 253),
  track('菊花台', '周杰伦', '依然范特西', 293),
  track('千里之外', '周杰伦', '依然范特西', 256),
  track('不能说的秘密', '周杰伦', '不能说的秘密', 296),
  track('珊瑚海', '周杰伦', '十一月的萧邦', 256),
  track('爱在西元前', '周杰伦', '范特西', 234),
  track('龙卷风', '周杰伦', 'Jay', 250),
  track('发如雪', '周杰伦', '十一月的萧邦', 299),
  track('一路向北', '周杰伦', 'J III MP3 Player', 295),
  track('蒲公英的约定', '周杰伦', '我很忙', 247),
  track('说好不哭', '周杰伦', '说好不哭', 222),
  track('花海', '周杰伦', '魔杰座', 264),
  track('枫', '周杰伦', '十一月的萧邦', 275),
  track('退后', '周杰伦', '依然范特西', 261),
  track('借口', '周杰伦', '七里香', 258),
  track('听妈妈的话', '周杰伦', '依然范特西', 265),
  track('东风破', '周杰伦', '叶惠美', 313),
  track('暗号', '周杰伦', '八度空间', 269),

  // === 陈奕迅 ===
  track('十年', '陈奕迅', '黑白灰', 205),
  track('浮夸', '陈奕迅', 'U87', 284),
  track('爱情转移', '陈奕迅', '认了吧', 260),
  track('K歌之王', '陈奕迅', '打得火热', 221),
  track('淘汰', '陈奕迅', '认了吧', 285),
  track('红玫瑰', '陈奕迅', '认了吧', 240),
  track('稳稳的幸福', '陈奕迅', '稳稳的幸福', 230),
  track('陪你度过漫长岁月', '陈奕迅', '陪安东尼度过漫长岁月', 242),
  track('最佳损友', '陈奕迅', 'Life Continues...', 234),
  track('葡萄成熟时', '陈奕迅', 'U87', 278),
  track('岁月如歌', '陈奕迅', 'Live For Today', 209),
  track('阴天快乐', '陈奕迅', 'Rice & Shine', 260),
  track('你的背包', '陈奕迅', 'Special Thanks To...', 236),
  track('兄妹', '陈奕迅', '黑白灰', 210),
  track('倾城', '陈奕迅', 'Concert YY', 264),
  track('单车', '陈奕迅', 'Shall We Dance? Shall We Talk!', 206),
  track('苦瓜', '陈奕迅', 'Stranger Under My Skin', 273),

  // === 林俊杰 ===
  track('江南', '林俊杰', '第二天堂', 268),
  track('曹操', '林俊杰', '曹操', 242),
  track('可惜没如果', '林俊杰', '新地球', 298),
  track('修炼爱情', '林俊杰', '因你而在', 287),
  track('不为谁而作的歌', '林俊杰', '和自己对话', 265),
  track('小酒窝', '林俊杰', 'JJ陆', 218),
  track('背对背拥抱', '林俊杰', '100天', 234),
  track('她说', '林俊杰', '她说', 320),
  track('学不会', '林俊杰', '学不会', 228),
  track('醉赤壁', '林俊杰', 'JJ陆', 281),
  track('美人鱼', '林俊杰', '第二天堂', 254),
  track('一千年以后', '林俊杰', '编号89757', 228),
  track('豆浆油条', '林俊杰', '第二天堂', 256),
  track('编号89757', '林俊杰', '编号89757', 246),
  track('当你', '林俊杰', '她说', 252),
  track('交换余生', '林俊杰', '幸存者', 259),
  track('关键词', '林俊杰', '和自己对话', 212),
  track('圣所', '林俊杰', '伟大的渺小', 229),

  // === 五月天 ===
  track('倔强', '五月天', '神的孩子都在跳舞', 261),
  track('知足', '五月天', '知足', 256),
  track('温柔', '五月天', '爱情万岁', 269),
  track('恋爱ing', '五月天', '知足', 170),
  track('干杯', '五月天', '第二人生', 289),
  track('你不是真正的快乐', '五月天', '后青春期的诗', 300),
  track('诺亚方舟', '五月天', '第二人生', 344),
  track('拥抱', '五月天', '五月天第一张创作专辑', 254),
  track('星空', '五月天', '第二人生', 283),
  track('伤心的人别听慢歌', '五月天', '步步', 215),
  track('志明与春娇', '五月天', '五月天第一张创作专辑', 278),
  track('后来的我们', '五月天', '自传', 346),
  track('派对动物', '五月天', '自传', 283),
  track('私奔到月球', '五月天', '离开地球表面', 228),

  // === G.E.M. 邓紫棋 ===
  track('泡沫', 'G.E.M. 邓紫棋', 'Xposed', 258),
  track('喜欢你', 'G.E.M. 邓紫棋', '喜欢你', 242),
  track('来自天堂的魔鬼', 'G.E.M. 邓紫棋', '新的心跳', 245),
  track('倒数', 'G.E.M. 邓紫棋', '另一个童话', 229),
  track('句号', 'G.E.M. 邓紫棋', '摩天动物园', 235),
  track('多远都要在一起', 'G.E.M. 邓紫棋', '新的心跳', 217),
  track('摩天动物园', 'G.E.M. 邓紫棋', '摩天动物园', 270),
  track('平凡天使', 'G.E.M. 邓紫棋', '平凡天使', 210),
  track('唯一', 'G.E.M. 邓紫棋', '启示录', 253),
  track('岩石里的花', 'G.E.M. 邓紫棋', '睡皇后', 237),
  track('差不多姑娘', 'G.E.M. 邓紫棋', '摩天动物园', 230),
  track('桃花诺', 'G.E.M. 邓紫棋', '上古情歌', 219),
  track('查克靠近', 'G.E.M. 邓紫棋', '新的心跳', 260),

  // === 王菲 ===
  track('传奇', '王菲', '传奇', 298),
  track('旋木', '王菲', '将爱', 253),
  track('容易受伤的女人', '王菲', 'Coming Home', 261),
  track('因为爱情', '王菲', 'Stranger Under My Skin', 217),
  track('如愿', '王菲', '我和我的父辈', 265),
  track('清风徐来', '王菲', '清风徐来', 284),
  track('致青春', '王菲', '致我们终将逝去的青春', 240),
  track('我愿意', '王菲', '迷', 272),
  track('暧昧', '王菲', 'Di-Dar', 280),
  track('人间', '王菲', '王菲', 285),

  // === 薛之谦 ===
  track('丑八怪', '薛之谦', '意外', 253),
  track('认真的雪', '薛之谦', '薛之谦', 261),
  track('刚刚好', '薛之谦', '初学者', 250),
  track('绅士', '薛之谦', '绅士', 291),
  track('暧昧', '薛之谦', '渡', 312),
  track('你还要我怎样', '薛之谦', '意外', 310),
  track('意外', '薛之谦', '意外', 288),
  track('动物世界', '薛之谦', '渡', 230),
  track('摩天大楼', '薛之谦', '怪咖', 228),
  track('像风一样', '薛之谦', '渡', 255),
  track('天外来物', '薛之谦', '天外来物', 257),
  track('违背的青春', '薛之谦', '怪咖', 322),
  track('狐狸', '薛之谦', '狐狸', 251),

  // === 毛不易 ===
  track('像我这样的人', '毛不易', '平凡的一天', 207),
  track('平凡的一天', '毛不易', '平凡的一天', 276),
  track('不染', '毛不易', '香蜜沉沉烬如霜', 325),
  track('借', '毛不易', '平凡的一天', 242),
  track('盛夏', '毛不易', '平凡的一天', 275),
  track('无问', '毛不易', '无问', 268),
  track('牧马城市', '毛不易', '老男孩', 258),
  track('一荤一素', '毛不易', '平凡的一天', 281),
  track('芬芳一生', '毛不易', '平凡的一天', 250),
  track('东北民谣', '毛不易', '小王', 304),
  track('给你给我', '毛不易', '平凡的一天', 236),

  // === 许嵩 ===
  track('素颜', '许嵩', '素颜', 238),
  track('断桥残雪', '许嵩', '自定义', 228),
  track('玫瑰花的葬礼', '许嵩', 'Vae新歌+精选珍藏合辑', 259),
  track('清明雨上', '许嵩', '自定义', 219),
  track('庐州月', '许嵩', '寻雾启示', 255),
  track('认错', '许嵩', '自定义', 271),
  track('有何不可', '许嵩', '自定义', 241),
  track('幻听', '许嵩', '梦游计', 273),
  track('山水之间', '许嵩', '不如吃茶去', 276),
  track('雅俗共赏', '许嵩', '青年晚报', 249),
  track('半城烟沙', '许嵩', '寻雾启示', 292),

  // === 李荣浩 ===
  track('年少有为', '李荣浩', '耳朵', 279),
  track('模特', '李荣浩', '模特', 306),
  track('李白', '李荣浩', '模特', 273),
  track('不将就', '李荣浩', '有理想', 313),
  track('喜剧之王', '李荣浩', '李荣浩', 261),
  track('戒烟', '李荣浩', '嗯', 293),
  track('麻雀', '李荣浩', '麻雀', 252),
  track('乌梅子酱', '李荣浩', '纵横四海', 251),
  track('作曲家', '李荣浩', '李荣浩', 227),
  track('爸爸妈妈', '李荣浩', '有理想', 285),
  track('歌谣', '李荣浩', '嗯', 294),
  track('老街', '李荣浩', '小黄', 318),

  // === 周深 ===
  track('大鱼', '周深', '大鱼海棠', 313),
  track('光亮', '周深', '紫禁城', 289),
  track('花开忘忧', '周深', '花开忘忧', 264),
  track('小美满', '周深', '热辣滚烫', 222),
  track('达拉崩吧', '周深', '歌手·当打之年', 275),
  track('若梦', '周深', '与君歌', 285),
  track('悬崖之上', '周深', '悬崖之上', 262),
  track('归途有风', '周深', '万里归途', 249),
  track('雪落下的声音', '周深', '延禧攻略', 311),
  track('缘起', '周深', '白蛇：缘起', 242),
  track('化身孤岛的鲸', '周深', '化身孤岛的鲸', 278),
  track('借过一下', '周深', '庆余年第二季', 255),

  // === 汪苏泷 ===
  track('有点甜', '汪苏泷', '万有引力', 235),
  track('年轮', '汪苏泷', '花千骨', 273),
  track('一笑倾城', '汪苏泷', '微微一笑很倾城', 231),
  track('万有引力', '汪苏泷', '万有引力', 214),
  track('小星星', '汪苏泷', '慢慢懂', 202),
  track('忽而今夏', '汪苏泷', '忽而今夏', 252),
  track('不分手的恋爱', '汪苏泷', '好安静', 208),
  track('剑魂', '汪苏泷', '射雕英雄传', 238),
  track('晴', '汪苏泷', '传世乐章', 256),

  // === 孙燕姿 ===
  track('遇见', '孙燕姿', 'The Moment', 210),
  track('绿光', '孙燕姿', '风筝', 193),
  track('天黑黑', '孙燕姿', '孙燕姿同名专辑', 238),
  track('我怀念的', '孙燕姿', '逆光', 289),
  track('逆光', '孙燕姿', '逆光', 294),
  track('开始懂了', '孙燕姿', '我要的幸福', 271),
  track('愚人的国度', '孙燕姿', '是时候', 246),
  track('克卜勒', '孙燕姿', '克卜勒', 247),
  track('神奇', '孙燕姿', '未完成', 259),
  track('爱情证书', '孙燕姿', '孙燕姿同名专辑', 259),

  // === 梁静茹 ===
  track('勇气', '梁静茹', '勇气', 241),
  track('宁夏', '梁静茹', '燕尾蝶', 210),
  track('暖暖', '梁静茹', '亲亲', 243),
  track('可惜不是你', '梁静茹', '丝路', 285),
  track('崇拜', '梁静茹', '崇拜', 234),
  track('分手快乐', '梁静茹', 'Sunrise 我喜欢', 277),
  track('情歌', '梁静茹', '静茹&情歌', 260),
  track('会呼吸的痛', '梁静茹', '崇拜', 273),
  track('燕尾蝶', '梁静茹', '燕尾蝶', 253),
  track('小手拉大手', '梁静茹', '亲亲', 246),

  // === 田馥甄 / 郁可唯 / 蔡健雅 / 张惠妹 ===
  track('小幸运', '田馥甄', '我的少女时代', 265),
  track('寂寞寂寞就好', '田馥甄', 'To Hebe', 275),
  track('魔鬼中的天使', '田馥甄', 'My Love', 239),
  track('你就不要想起我', '田馥甄', '渺小', 280),
  track('爱了很久的朋友', '田馥甄', '后来的我们', 292),
  track('不醉不会', '田馥甄', '渺小', 244),
  track('时间煮雨', '郁可唯', '小时代', 255),
  track('知否知否', '郁可唯', '知否知否应是绿肥红瘦', 277),
  track('路过人间', '郁可唯', '路过人间', 255),
  track('去有风的地方', '郁可唯', '去有风的地方', 238),
  track('红色高跟鞋', '蔡健雅', '若你碰到他', 206),
  track('达尔文', '蔡健雅', 'Goodbye & Hello', 265),
  track('抛物线', '蔡健雅', '若你碰到他', 276),
  track('空白格', '蔡健雅', 'Goodbye & Hello', 252),
  track('越来越不懂', '蔡健雅', 'Goodbye & Hello', 249),
  track('听海', '张惠妹', 'Bad Boy', 318),
  track('记得', '张惠妹', '真实', 290),
  track('我最亲爱的', '张惠妹', '你在看我吗', 284),
  track('剪爱', '张惠妹', '姐妹', 302),
  track('人质', '张惠妹', '我要快乐？', 228),
  track('连名带姓', '张惠妹', '偷故事的人', 322),

  // === 莫文蔚 / 刘若英 / 张靓颖 / 杨丞琳 ===
  track('盛夏的果实', '莫文蔚', '十二楼的莫文蔚', 250),
  track('阴天', '莫文蔚', '你可以', 242),
  track('忽然之间', '莫文蔚', '就是莫文蔚', 201),
  track('他不爱我', '莫文蔚', '我要说', 238),
  track('这世界那么多人', '莫文蔚', '我要你', 285),
  track('广岛之恋', '莫文蔚', '做自己', 308),
  track('为爱痴狂', '刘若英', '少女小渔的美丽与哀愁', 310),
  track('很爱很爱你', '刘若英', '很爱很爱你', 282),
  track('原来你也在这里', '刘若英', '我的失败与伟大', 225),
  track('我们没有在一起', '刘若英', '在一起', 285),
  track('成全', '刘若英', '年华', 262),
  track('如果这就是爱情', '张靓颖', '我相信', 283),
  track('终于等到你', '张靓颖', '咱们结婚吧', 295),
  track('天下无双', '张靓颖', '神雕侠侣', 314),
  track('我们说好的', '张靓颖', 'Update', 268),
  track('我的梦', '张靓颖', '我的梦', 214),
  track('暧昧', '杨丞琳', '暧昧', 264),
  track('年轮说', '杨丞琳', '年轮说', 266),
  track('带我走', '杨丞琳', '半熟宣言', 289),
  track('左边', '杨丞琳', '遇上爱', 274),

  // === Beyond & 粤语经典 ===
  track('光辉岁月', 'Beyond', '命运派对', 301),
  track('真的爱你', 'Beyond', 'Beyond IV', 277),
  track('喜欢你', 'Beyond', '秘密警察', 273),
  track('不再犹豫', 'Beyond', '犹豫', 252),
  track('情人', 'Beyond', '乐与怒', 318),
  track('冷雨夜', 'Beyond', '现代舞台', 261),
  track('谁伴我闯荡', 'Beyond', '犹豫', 261),
  track('红日', '李克勤', '红日', 287),
  track('月半小夜曲', '李克勤', 'Purple Dream', 292),
  track('护花使者', '李克勤', '雨中街头剧', 196),
  track('风继续吹', '张国荣', '风继续吹', 312),
  track('沉默是金', '张国荣', 'Hot Summer', 249),
  track('当爱已成往事', '张国荣', '宠爱', 278),
  track('怪你过分美丽', '张国荣', '红', 290),
  track('讲不出再见', '谭咏麟', '梦幻的笑容', 295),
  track('朋友', '谭咏麟', '暴风女神 Lorelei', 284),
  track('水中花', '谭咏麟', '心手相连', 252),
  track('偏偏喜欢你', '陈百强', '偏偏喜欢你', 212),
  track('一生何求', '陈百强', '一生何求', 285),

  // === 朴树 / 赵雷 / 房东的猫 / 柳爽 / 逃跑计划 / 告五人 / 陈粒 / 新裤子 / 痛仰 ===
  track('那些花儿', '朴树', '我去2000年', 294),
  track('生如夏花', '朴树', '生如夏花', 293),
  track('白桦林', '朴树', '我去2000年', 228),
  track('清白之年', '朴树', '猎户星座', 283),
  track('旅途', '朴树', '我去2000年', 260),
  track('南方姑娘', '赵雷', '赵小雷', 333),
  track('画', '赵雷', '赵小雷', 227),
  track('理想', '赵雷', '吉姆餐厅', 296),
  track('鼓楼', '赵雷', '无法长大', 285),
  track('少年锦时', '赵雷', '吉姆餐厅', 283),
  track('我记得', '赵雷', '署前街少年', 329),
  track('玛丽', '赵雷', '无法长大', 297),
  track('下一站茶山刘', '房东的猫', '房东的猫', 271),
  track('美好事物', '房东的猫', '房东的猫', 248),
  track('秋酿', '房东的猫', '房东的猫', 274),
  track('往往', '房东的猫', '柔软', 242),
  track('爱你就像爱生命', '房东的猫', '柔软', 246),
  track('玫瑰窃贼', '柳爽', '如影', 286),
  track('姥爷', '柳爽', '1st.星球', 269),
  track('莫妮卡', '柳爽', '如影', 254),
  track('一万次悲伤', '逃跑计划', '世界', 254),
  track('哪里是你的拥抱', '逃跑计划', '哪里是你的拥抱', 251),
  track('爱人错过', '告五人', '我肯定在几百年前就说过爱你', 292),
  track('披星戴月的想你', '告五人', '披星戴月的想你', 347),
  track('在这座城市遗失了你', '告五人', '运气来得若有似无', 341),
  track('好不容易', '告五人', '华灯初上', 326),
  track('唯一', '告五人', '运气来得若有似无', 270),
  track('给你一瓶魔法药水', '告五人', '给你一瓶魔法药水', 239),
  track('这是我一生中最勇敢的瞬间', '棱镜', '这是我一生中最勇敢的瞬间', 266),
  track('克林', '棱镜', '无法以名状的快乐', 262),
  track('没有理想的人不伤心', '新裤子', '生命因你而火热', 298),
  track('生活因你而火热', '新裤子', '生命因你而火热', 280),
  track('你要跳舞吗', '新裤子', 'Go East', 237),
  track('公路之歌', '痛仰', '不要停止我的音乐', 277),
  track('再见杰克', '痛仰', '盛开', 244),
  track('西湖', '痛仰', '不要停止我的音乐', 318),
  track('奇妙能力歌', '陈粒', '如也', 253),
  track('小半', '陈粒', '小梦大半', 297),
  track('易燃易爆炸', '陈粒', '如也', 200),
  track('走马', '陈粒', '如也', 235),

  // === 林宥嘉 / 周兴哲 / 陶喆 / 王力宏 / 张杰 / 颜人中 ===
  track('说谎', '林宥嘉', '感官/世界', 271),
  track('残酷月光', '林宥嘉', '神秘嘉宾', 248),
  track('浪费', '林宥嘉', '大小说家', 307),
  track('兜圈', '林宥嘉', '必娶女人', 243),
  track('想自由', '林宥嘉', '美妙生活', 252),
  track('以后别做朋友', '周兴哲', '学着爱', 260),
  track('你好不好', '周兴哲', '爱，教会我们的事', 285),
  track('怎么了', '周兴哲', '终于了解自由', 320),
  track('永不失联的爱', '周兴哲', '如果雨之后', 259),
  track('爱很简单', '陶喆', 'David Tao', 270),
  track('流沙', '陶喆', 'David Tao', 302),
  track('就是爱你', '陶喆', '太平盛世', 262),
  track('小镇姑娘', '陶喆', "I'm OK", 296),
  track('找自己', '陶喆', "I'm OK", 304),
  track('普通朋友', '陶喆', "I'm OK", 256),
  track('唯一', '王力宏', '唯一', 262),
  track('大城小爱', '王力宏', '盖世英雄', 226),
  track('你不知道的事', '王力宏', '十八般武艺', 278),
  track('爱的就是你', '王力宏', '唯一', 271),
  track('花田错', '王力宏', '盖世英雄', 237),
  track('需要人陪', '王力宏', '十八般武艺', 251),
  track('这就是爱', '张杰', '这，就是爱', 269),
  track('逆战', '张杰', 'One Chance', 235),
  track('勿忘心安', '张杰', '穿越三部曲', 264),
  track('天下', '张杰', '明天过后', 219),
  track('他不懂', '张杰', '爱，不解释', 235),
  track('嗜好', '颜人中', '嗜好', 234),
  track('有些', '颜人中', '有些', 217),
  track('慢慢', '颜人中', '失眠症候群', 240),

  // === 华语怀旧金曲 & 国民热歌 ===
  track('心太软', '任贤齐', '心太软', 349),
  track('伤心太平洋', '任贤齐', '爱像太平洋', 266),
  track('对面的女孩看过来', '任贤齐', '爱像太平洋', 189),
  track('天涯', '任贤齐', '为爱走天涯', 257),
  track('爱如潮水', '张信哲', '心事', 272),
  track('过火', '张信哲', '宽容', 301),
  track('信仰', '张信哲', '信仰', 253),
  track('白月光', '张信哲', '下一个永远', 271),
  track('黄昏', '周传雄', 'Transfer', 344),
  track('寂寞沙洲冷', '周传雄', '星空下的传说', 273),
  track('青花', '周传雄', '蓝色土耳其', 298),
  track('记事本', '周传雄', '我在身边', 258),
  track('冬天的秘密', '周传雄', '恋人创世纪', 271),
  track('最炫民族风', '凤凰传奇', '最炫民族风', 284),
  track('月亮之上', '凤凰传奇', '月亮之上', 234),
  track('自由飞翔', '凤凰传奇', '吉祥如意', 249),
  track('奢香夫人', '凤凰传奇', '最炫民族风', 259),
  track('山河图', '凤凰传奇', '山河图', 235),
  track('那些年', '胡夏', '那些年，我们一起追的女孩', 371),
  track('Summer', '久石让', '菊次郎的夏天', 146),
  track('天空之城', '久石让', '天空之城', 242),
  track('Lemon', '米津玄师', 'STRAY SHEEP', 255),

  // === AI 音乐：网易云等平台 2025-2026 年度 AI 歌曲（ID 与封面都取自网易云，点开即播）===
  online('2757141520', '若一去不回', 'Innokids英之子乐队', '若一去不回', 245, 'https://p1.music.126.net/PbLv6A6hu3SeFOtozmzw3w==/109951172174107006.jpg'),
  online('3313010501', '美猴亡', '漫游会议室', '美猴亡', 178, 'https://p1.music.126.net/VmvtiU7dsf_UDIWPrGkQLQ==/109951172219820390.jpg'),
  online('3324117652', '菩萨鱼', '漫游会议室', '菩萨鱼', 225, 'https://p2.music.126.net/TFkV817EtWxVbFDa38gzOg==/109951172512071318.jpg'),
  online('3362244779', '喜欢到不喜欢为止', 'kda kk', '喜欢到不喜欢为止', 211, 'https://p1.music.126.net/b3a5WeLrx2NFswRbLjRUUQ==/109951172931915148.jpg'),
  online('3377138219', '乐鸣东方', '洛天依', '乐鸣东方', 243, 'https://p1.music.126.net/dfwZ624068i-IvFSAmvuSg==/109951173154927542.jpg'),
  online('3358345179', '为蓝', 'Yuri尤栗', '为蓝', 175, 'https://p1.music.126.net/a-RE8C9SHV2TeI51uqj_Uw==/109951172872614445.jpg'),
  online('3374253300', '不跪的花', '央金拉姆.阿依', '不跪的花', 153, 'https://p2.music.126.net/ZhGgVd4aIq5SLDUfEu7RfA==/109951173114375461.jpg'),
  online('3389343998', '这一次', '许白Xub', '下雨的声音', 243, 'https://p1.music.126.net/vKNp2L_msxqv8MnSrEf3bg==/109951173098929646.jpg'),
  online('3384834496', '指纹', '双面胶', '指纹', 248, 'https://p2.music.126.net/LWywd1FB6KWvjxjQ0USYeg==/109951173260122431.jpg'),
  online('2750240190', '我是人间惆怅客', '空想之喵', '我是人间惆怅客', 208, 'https://p2.music.126.net/sPMEbWpOg3h9JeLBmRjPLA==/109951172070541360.jpg'),
  online('3455861344', '过来人', '喆FILM', '过来人', 296, 'https://p2.music.126.net/a8suDyPt1Ycz5mEGps7xBw==/109951174197991930.jpg'),
  online('3346545972', '解闷玩偶', '忙里偷咸鱼', '终不忠', 192, 'https://p1.music.126.net/pBpU0KIyli_Vc-wle-N81g==/109951172652484074.jpg'),
  online('2673706285', '七天爱人', 'Yapie', '核觅', 138, 'https://p2.music.126.net/gglzHihSPdc-nLm9mK58mg==/109951170470142459.jpg'),
  online('3461875443', '慌啥子嘛（粤语版）', '重庆阿举粤语音乐', '慌啥子嘛·系列', 187, 'https://p1.music.126.net/GYZ9kLsTyEk8Kwr5Cfr9JA==/109951174292712699.jpg'),
  online('3401071248', '生气了（OMG你吓到我了）', '饼饼有礼 / 大碗小面', '生气了', 137, 'https://p1.music.126.net/yi5LuBchqG4YC8ivZtmSjg==/109951173498306723.jpg'),
];

const EXTRA_TRACKS: Track[] = ANDROID_EXTRA_TRACKS.map((t, i) => ({
  id: `android-extra-${i}`,
  name: t.name,
  artist: t.artist,
  album: t.album,
  source: 'netease',
  duration: 240,
}));

export const TRACKS: Track[] = (() => {
  const seen = new Set<string>();
  const unique: Track[] = [];
  for (const t of [...RAW_TRACKS, ...EXTRA_TRACKS]) {
    const key = `${t.name.trim()}__${t.artist.trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(t);
  }
  return unique;
})();

const pick = (...names: string[]): Track[] =>
  names
    .map((name) => TRACKS.find((t) => t.name === name))
    .filter((t): t is Track => Boolean(t));

export const PLAYLISTS: Playlist[] = [
  {
    id: 'midnight-loop',
    motif: 'nebula',
    name: '深夜循环',
    desc: '深夜专属的温柔氛围音与慢拍旋律，陪伴每一个失眠夜。',
    plays: '12.4万',
    owner: '影小集音乐',
    tags: ['夜晚', '治愈', '慢歌'],
    tracks: pick(
      '海底', '晚安', '红豆', '后来', '消愁', '漠河舞厅', '云烟成雨', '一生所爱',
      '大鱼', '像我这样的人', '好久不见', '搁浅', '可惜没如果', '浪费', '小半',
      '嗜好', '这世界那么多人', '空白格', '忽然之间', '白月光', '魔鬼中的天使',
      '说谎', '阴天快乐', '陪你度过漫长岁月'
    ),
  },
  {
    id: 'ambient-lab',
    motif: 'mist',
    name: '氛围实验室',
    desc: '空旷混响与轻盈律动，写稿、阅读、放空时最合适的背景。',
    plays: '2.8万',
    owner: '影小集音乐',
    tags: ['氛围', '专注', '纯享'],
    tracks: pick(
      '云烟成雨', '雨爱', '慢慢喜欢你', '如果当时', '漠河舞厅', '画心',
      'Summer', '天空之城', 'Lemon', '克林', '清白之年', '化身孤岛的鲸',
      '路过人间', '去有风的地方', '旋木', '人间', '理想', '画', '秋酿', '往往'
    ),
  },
  {
    id: 'ost-collection',
    motif: 'city',
    name: '收藏的影视原声',
    desc: '那些让你在片尾字幕亮起时舍不得退出播放器的旋律。',
    plays: '5.6万',
    owner: '影小集音乐',
    tags: ['影视原声', '回忆'],
    tracks: pick(
      '一生所爱', '画心', '匆匆那年', '孤勇者', '光年之外', '雨爱',
      '大鱼', '小幸运', '那些年', '知否知否', '时间煮雨', '雪落下的声音',
      '不能说的秘密', '一路向北', '菊花台', '桃花诺', '不染', '年轮',
      '一笑倾城', '如愿', '致青春', '当爱已成往事', '终于等到你', '你不知道的事'
    ),
  },
  {
    id: 'commute-charge',
    motif: 'sunset',
    name: '通勤充电',
    desc: '地铁与早高峰的节奏补给，从第一站就有精神。',
    plays: '8.1万',
    owner: '影小集音乐',
    tags: ['通勤', '元气'],
    tracks: pick(
      '海阔天空', '夜空中最亮的星', '平凡之路', '孤勇者', '稻香', '突然好想你',
      '倔强', '派对动物', '恋爱ing', '绿光', '神奇', '红日', '护花使者',
      '你要跳舞吗', '公路之歌', '最炫民族风', '山河图', '奢香夫人', '逆战',
      '曹操', '编号89757', '圣所', '干杯', '私奔到月球'
    ),
  },
  {
    id: 'mandarin-picks',
    motif: 'nebula',
    name: '华语精选',
    desc: '华语流行里最耐听的那一档，循环十遍也不会腻。',
    plays: '9.7万',
    owner: '影小集音乐',
    tags: ['华语', '流行'],
    tracks: pick(
      '起风了', '晴天', '富士山下', '演员', '慢慢喜欢你', '稻香', '后来',
      '七里香', '青花瓷', '江南', '修炼爱情', '遇见', '我怀念的', '勇气',
      '可惜不是你', '十年', '爱情转移', '年少有为', '模特', '丑八怪',
      '刚刚好', '以后别做朋友', '永不失联的爱', '爱很简单', '唯一', '红玫瑰'
    ),
  },
  {
    id: 'indie-folk',
    motif: 'mist',
    name: '独立民谣',
    desc: '木吉他与故事感，适合一个人走很长的路。',
    plays: '3.2万',
    owner: '影小集音乐',
    tags: ['民谣', '独立'],
    tracks: pick(
      '成都', '平凡之路', '漠河舞厅', '云烟成雨', '消愁',
      '南方姑娘', '鼓楼', '理想', '少年锦时', '我记得', '画',
      '那些花儿', '生如夏花', '白桦林', '下一站茶山刘', '美好事物', '秋酿',
      '玫瑰窃贼', '奇妙能力歌', '走马', '易燃易爆炸', '一荤一素', '东北民谣'
    ),
  },
  {
    id: 'cantopop-classics',
    motif: 'city',
    name: '粤语经典留声',
    desc: '港乐黄金年代的深情与热血，每一首都是时代的回响。',
    plays: '7.4万',
    owner: '影小集音乐',
    tags: ['粤语', '经典'],
    tracks: pick(
      '海阔天空', '光辉岁月', '真的爱你', '喜欢你', '不再犹豫', '情人', '冷雨夜',
      '富士山下', '浮夸', 'K歌之王', '最佳损友', '葡萄成熟时', '岁月如歌',
      '倾城', '单车', '苦瓜', '一生所爱', '红日', '月半小夜曲', '护花使者',
      '风继续吹', '沉默是金', '怪你过分美丽', '讲不出再见', '偏偏喜欢你', '一生何求'
    ),
  },
  {
    id: 'jay-chou-universe',
    motif: 'sunset',
    name: '周杰伦青春回忆录',
    desc: '耳机里循环过整个学生时代的旋律，前奏一响就回到从前。',
    plays: '18.6万',
    owner: '影小集音乐',
    tags: ['华语', '青春'],
    tracks: pick(
      '晴天', '七里香', '稻香', '青花瓷', '夜曲', '告白气球', '搁浅', '简单爱',
      '以父之名', '兰亭序', '菊花台', '千里之外', '不能说的秘密', '珊瑚海',
      '爱在西元前', '龙卷风', '发如雪', '一路向北', '蒲公英的约定', '说好不哭',
      '花海', '枫', '退后', '借口', '听妈妈的话', '东风破', '暗号'
    ),
  },
  {
    id: 'band-livehouse',
    motif: 'nebula',
    name: '乐队与现场热浪',
    desc: '鼓点、吉他失真与大合唱，把 Livehouse 的热浪装进口袋。',
    plays: '4.5万',
    owner: '影小集音乐',
    tags: ['摇滚', '乐队'],
    tracks: pick(
      '海阔天空', '夜空中最亮的星', '一万次悲伤', '突然好想你', '倔强', '知足',
      '温柔', '干杯', '诺亚方舟', '爱人错过', '披星戴月的想你', '在这座城市遗失了你',
      '给你一瓶魔法药水', '没有理想的人不伤心', '生活因你而火热', '你要跳舞吗',
      '公路之歌', '再见杰克', '西湖', '这是我一生中最勇敢的瞬间'
    ),
  },
  {
    id: 'nostalgic-hits',
    motif: 'mist',
    name: '华语怀旧金曲榜',
    desc: '那些KTV必点与街角广播里的老歌，越听越有味道。',
    plays: '6.3万',
    owner: '影小集音乐',
    tags: ['经典', '华语'],
    tracks: pick(
      '后来', '红豆', '听海', '记得', '我愿意', '心太软', '伤心太平洋', '天涯',
      '爱如潮水', '过火', '信仰', '黄昏', '寂寞沙洲冷', '青花', '记事本',
      '盛夏的果实', '阴天', '他不爱我', '为爱痴狂', '很爱很爱你', '成全',
      '流沙', '小镇姑娘', '找自己', '偏偏喜欢你'
    ),
  },
  {
    id: 'ai-hits',
    motif: 'nebula',
    name: 'AI 热歌 · 2026',
    desc: '网易云等平台年度 AI 歌曲精选：从《若一去不回》到《美猴亡》，AI 写进榜单的那一年。',
    plays: '18.6万',
    owner: '影小集 AI 电台',
    tags: ['AI 音乐', '年度精选'],
    tracks: pick(
      '若一去不回', '美猴亡', '菩萨鱼', '喜欢到不喜欢为止', '乐鸣东方', '为蓝',
      '不跪的花', '这一次', '指纹', '我是人间惆怅客', '过来人', '解闷玩偶'
    ),
  },
  {
    id: 'ai-god',
    motif: 'city',
    name: 'AI 神曲制造机',
    desc: '刷屏最短路径：方言、梗、洗脑副歌，AI 一天能产一百首，能火的就这几首。',
    plays: '9.2万',
    owner: '影小集 AI 电台',
    tags: ['AI 音乐', '神曲', '洗脑'],
    tracks: pick(
      '慌啥子嘛（粤语版）', '生气了（OMG你吓到我了）', '七天爱人', '解闷玩偶',
      '过来人', '菩萨鱼', '美猴亡', '指纹'
    ),
  },
];

export const HOME_TILES: {
  id: string;
  name: string;
  hint: string;
  playlistId: string;
  motif: 'nebula' | 'mist' | 'city' | 'sunset';
}[] = [
  { id: 'new', name: '热门新歌', hint: '本周上新', playlistId: 'commute-charge', motif: 'sunset' },
  { id: 'daily', name: '今日推荐', hint: '为你挑选', playlistId: 'midnight-loop', motif: 'mist' },
  { id: 'mandarin', name: '华语精选', hint: '经典耐听', playlistId: 'mandarin-picks', motif: 'nebula' },
];

export const RANK_BOARDS: {
  id: string;
  playlistId: string;
  name: string;
  hint: string;
  trackNames: string[];
}[] = [
  {
    id: 'hot',
    playlistId: 'rank-hot',
    name: '热歌榜',
    hint: '每日更新',
    trackNames: [
      '起风了', '孤勇者', '晴天', '稻香', '七里香', '富士山下', '十年', '演员',
      '消愁', '海阔天空', '后来', '光年之外', '成都', '平凡之路', '夜空中最亮的星', '红豆',
      '突然好想你', '江南', '可惜没如果', '修炼爱情', '泡沫', '传奇', '丑八怪', '像我这样的人',
      '年少有为', '大鱼', '小幸运', '遇见', '勇气', '盛夏的果实', '一生所爱', '画心',
      '青花瓷', '夜曲', '告白气球', '爱情转移', '稳稳的幸福', '慢慢喜欢你', '匆匆那年', '好久不见',
    ],
  },
  {
    id: 'new',
    playlistId: 'rank-new',
    name: '新歌榜',
    hint: '本周上新',
    trackNames: [
      '漠河舞厅', '云烟成雨', '雨爱', '乌梅子酱', '这世界那么多人', '花开忘忧', '小美满', '去有风的地方',
      '我记得', '爱人错过', '给你一瓶魔法药水', '唯一', '如愿', '光亮', '若梦', '归途有风',
      '借过一下', '天外来物', '交换余生', '说好不哭', '句号', '平凡天使', '路过人间', '知否知否',
      '嗜好', '有些', '慢慢', '披星戴月的想你', '在这座城市遗失了你', '好不容易', '克林', '这是我一生中最勇敢的瞬间',
      '山河图', '奢香夫人', '化身孤岛的鲸', '悬崖之上', '没有理想的人不伤心', '生活因你而火热', '你要跳舞吗', 'Lemon',
    ],
  },
  {
    id: 'rising',
    playlistId: 'rank-rising',
    name: '飙升榜',
    hint: '热度飙升',
    trackNames: [
      '海底', '晚安', '如果当时', '玫瑰窃贼', '断桥残雪', '素颜', '庐州月', '有何不可',
      '黄昏', '寂寞沙洲冷', '青花', '爱如潮水', '过火', '心太软', '伤心太平洋', '浮夸',
      'K歌之王', '红玫瑰', '最佳损友', '月半小夜曲', '红日', '风继续吹', '光辉岁月', '真的爱你',
      '喜欢你', '倔强', '知足', '温柔', '你不是真正的快乐', '我怀念的', '可惜不是你', '魔鬼中的天使',
      '红色高跟鞋', '达尔文', '听海', '记得', '说谎', '浪费', '以后别做朋友', '永不失联的爱',
    ],
  },
  {
    id: 'ai',
    playlistId: 'rank-ai',
    name: 'AI 热播榜',
    hint: 'AI 生成实时热度',
    trackNames: [
      '若一去不回', '美猴亡', '菩萨鱼', '喜欢到不喜欢为止', '乐鸣东方', '为蓝',
      '不跪的花', '这一次', '指纹', '我是人间惆怅客', '过来人', '解闷玩偶',
      '七天爱人', '慌啥子嘛（粤语版）', '生气了（OMG你吓到我了）',
    ],
  },
];

export const RANK_PLAYLISTS: Playlist[] = RANK_BOARDS.map((b, idx) => ({
  id: b.playlistId,
  motif: (['nebula', 'mist', 'sunset'] as const)[idx % 3],
  name: b.name,
  desc: `${b.hint} · 收录 ${b.trackNames.length} 首热门曲目`,
  plays: idx === 0 ? '38.6万' : idx === 1 ? '21.4万' : idx === 2 ? '29.8万' : '18.6万',
  owner: '影小集音乐榜',
  tags: ['排行榜', b.name],
  tracks: pick(...b.trackNames),
}));

export const MUSIC_CATEGORIES: { id: string; name: string; playlistIds: string[] }[] = [
  { id: 'night', name: '深夜', playlistIds: ['midnight-loop', 'ambient-lab'] },
  { id: 'commute', name: '通勤', playlistIds: ['commute-charge', 'band-livehouse'] },
  { id: 'ost', name: '影视原声', playlistIds: ['ost-collection'] },
  { id: 'mandarin', name: '华语', playlistIds: ['mandarin-picks', 'jay-chou-universe', 'nostalgic-hits'] },
  { id: 'cantonese', name: '粤语', playlistIds: ['cantopop-classics'] },
  { id: 'folk', name: '民谣', playlistIds: ['indie-folk'] },
  { id: 'ai', name: 'AI 音乐', playlistIds: ['ai-hits', 'ai-god'] },
];

/** 全部艺人（按曲库出现顺序去重） */
export const ARTISTS: { name: string; tracks: Track[] }[] = (() => {
  const map = new Map<string, Track[]>();
  for (const t of TRACKS) {
    const list = map.get(t.artist);
    if (list) list.push(t);
    else map.set(t.artist, [t]);
  }
  return Array.from(map, ([name, tracks]) => ({ name, tracks }));
})();

function cleanSongNameKey(value: string): string {
  return (value ?? '').toLowerCase().replace(/[\s\-–—_·•，。、【】（）()《》&/,、]+/g, '');
}

/** 歌手详情歌单：本地曲库先占位，打开详情时再联网扩充为歌手尽可能全的歌曲。 */
export const ARTIST_PLAYLISTS = new Map<string, Playlist>();
for (const artist of ARTISTS) {
  const id = `artist-${artist.name}`;
  const sorted = artist.tracks.slice().sort((a, b) => a.album.localeCompare(b.album) || a.name.localeCompare(b.name));
  const albumCount = new Set(sorted.map((t) => t.album).filter(Boolean)).size;
  ARTIST_PLAYLISTS.set(id, {
    id,
    name: artist.name,
    desc: `歌手 · 共 ${sorted.length} 首歌曲 / ${albumCount} 张专辑`,
    plays: `${sorted.length} 首`,
    owner: '影小集 · 歌手',
    tags: ['歌手', artist.name],
    motif: 'sunset',
    tracks: sorted,
  });
}

export function artistPlaylistId(name: string): string {
  return `artist-${name}`;
}

const artistExpandedNames = new Set<string>();

export function isArtistExpanded(name: string): boolean {
  return artistExpandedNames.has(name);
}

export function artistCachedTracks(name: string): Track[] | null {
  const pl = ARTIST_PLAYLISTS.get(artistPlaylistId(name));
  if (!pl || !artistExpandedNames.has(name)) return null;
  return pl.tracks;
}

export function setArtistPlaylistTracks(name: string, remote: Track[]): Playlist {
  const id = artistPlaylistId(name);
  const base = ARTIST_PLAYLISTS.get(id);
  if (!base) {
    const fallback: Playlist = { id, name, desc: '歌手', tracks: remote.slice() };
    ARTIST_PLAYLISTS.set(id, fallback);
    artistExpandedNames.add(name);
    return fallback;
  }
  if (!remote.length) return base;
  const merged: Track[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  for (const tr of remote) {
    const idKey = tr.id || `n:${tr.name}|${tr.artist}`;
    if (seenIds.has(idKey)) continue;
    const nameKey = cleanSongNameKey(tr.name);
    if (nameKey && seenNames.has(nameKey)) continue;
    seenIds.add(idKey);
    if (nameKey) seenNames.add(nameKey);
    merged.push(tr);
  }
  for (const tr of base.tracks) {
    const nameKey = cleanSongNameKey(tr.name);
    if (nameKey && seenNames.has(nameKey)) continue;
    if (tr.id && seenIds.has(tr.id)) continue;
    if (nameKey) seenNames.add(nameKey);
    if (tr.id) seenIds.add(tr.id);
    merged.push(tr);
  }
  const albumCount = new Set(merged.map((t) => t.album).filter(Boolean)).size;
  const updated: Playlist = {
    ...base,
    desc: `歌手 · 共 ${merged.length} 首歌曲 / ${albumCount} 张专辑`,
    plays: `${merged.length} 首`,
    tracks: merged,
  };
  ARTIST_PLAYLISTS.set(id, updated);
  artistExpandedNames.add(name);
  return updated;
}

export type Album = { key: string; name: string; artist: string; tracks: Track[] };

/** 专辑：把曲库里专辑名相同、且收了两首以上的歌聚成一张专辑，按曲目数排序 */
export const ALBUMS: Album[] = (() => {
  const map = new Map<string, { name: string; artist: string; tracks: Track[] }>();
  for (const t of TRACKS) {
    const album = (t.album || '').trim();
    if (!album) continue;
    const hit = map.get(album);
    if (hit) {
      if (!hit.tracks.some((x) => x.name === t.name)) hit.tracks.push(t);
    } else {
      map.set(album, { name: album, artist: t.artist, tracks: [t] });
    }
  }
  return Array.from(map, ([name, v]) => ({ key: `album-${name}`, name, artist: v.artist, tracks: v.tracks }))
    .filter((a) => a.tracks.length >= 2)
    .sort((a, b) => b.tracks.length - a.tracks.length || a.name.localeCompare(b.name));
})();

export function playlistById(id: string): Playlist | undefined {
  return (
    PLAYLISTS.find((p) => p.id === id) ??
    RANK_PLAYLISTS.find((p) => p.id === id) ??
    ARTIST_PLAYLISTS.get(id)
  );
}

/** 首页「音乐特辑」播放的推荐池 */
export const RECOMMEND_POOL: Track[] = PLAYLISTS[0].tracks.concat(PLAYLISTS[1].tracks).filter(
  (t, i, arr) => arr.findIndex((x) => x.name === t.name) === i
);

/** AI 音乐池：首页「AI 音乐」横滑区与 AI 电台共用，全部带网易云 ID，点开即响 */
export const AI_TRACKS: Track[] = (() => {
  const hit = PLAYLISTS.find((p) => p.id === 'ai-hits')?.tracks ?? [];
  const god = PLAYLISTS.find((p) => p.id === 'ai-god')?.tracks ?? [];
  const all = hit.concat(god);
  return all.filter((t, i) => all.findIndex((x) => x.id === t.id) === i);
})();
