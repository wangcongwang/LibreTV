package com.yingxiaoji.app.data.catalog

import com.yingxiaoji.app.data.model.MusicCategory
import com.yingxiaoji.app.data.model.MusicPlaylist
import com.yingxiaoji.app.data.model.RankBoard
import com.yingxiaoji.app.data.model.Track
import com.yingxiaoji.app.data.model.UserPlaylist

data class HomeTile(
    val id: String,
    val name: String,
    val hint: String,
    val playlistId: String
)

data class ArtistInfo(
    val name: String,
    val tracks: List<Track>
)

data class AlbumInfo(
    val key: String,
    val name: String,
    val artist: String,
    val tracks: List<Track>
)

object MusicCatalog {
    private fun t(name: String, artist: String, album: String, duration: Int, picId: String = "") =
        Track(id = "", name = name, artist = artist, album = album, picId = picId, source = "netease", duration = duration)

    private fun online(id: String, name: String, artist: String, album: String, duration: Int, cover: String) =
        Track(id = id, name = name, artist = artist, album = album, source = "netease", duration = duration, cover = cover)

    /** 大曲库种子：歌名 to 专辑。id 留空，播放时按“歌名 + 歌手”实时解析音源。 */
    private val EXTRA_SONGS: List<Pair<String, List<Pair<String, String>>>> = listOf(
        "周杰伦" to listOf(
            "龙卷风" to "Jay", "星晴" to "Jay", "可爱女人" to "Jay", "娘子" to "Jay",
            "开不了口" to "范特西", "双截棍" to "范特西", "安静" to "范特西", "上海一九四三" to "范特西",
            "半岛铁盒" to "八度空间", "暗号" to "八度空间", "回到过去" to "八度空间", "米兰的小铁匠" to "八度空间",
            "以父之名" to "叶惠美", "东风破" to "叶惠美", "你听得到" to "叶惠美", "她的睫毛" to "叶惠美",
            "断了的弦" to "寻找周杰伦", "轨迹" to "寻找周杰伦", "借口" to "七里香", "园游会" to "七里香",
            "外婆" to "七里香", "将军" to "七里香", "发如雪" to "十一月的萧邦", "黑色毛衣" to "十一月的萧邦",
            "珊瑚海" to "十一月的萧邦", "一路向北" to "十一月的萧邦", "枫" to "依然范特西", "听妈妈的话" to "依然范特西",
            "千里之外" to "依然范特西", "菊花台" to "依然范特西", "本草纲目" to "依然范特西", "退后" to "依然范特西",
            "心雨" to "依然范特西", "牛仔很忙" to "我很忙", "彩虹" to "我很忙", "蒲公英的约定" to "我很忙",
            "最长的电影" to "我很忙", "给我一首歌的时间" to "魔杰座", "说好的幸福呢" to "魔杰座", "兰亭序" to "魔杰座",
            "花海" to "魔杰座", "烟花易冷" to "跨时代", "超人不会飞" to "跨时代", "雨下一整晚" to "跨时代",
            "明明就" to "十二新作", "算什么男人" to "哎呦，不错哦", "手写的从前" to "哎呦，不错哦", "听见下雨的声音" to "哎呦，不错哦",
            "床边故事" to "周杰伦的床边故事", "不该" to "周杰伦的床边故事", "等你下课" to "等你下课", "说好不哭" to "说好不哭",
            "Mojito" to "Mojito", "最伟大的作品" to "最伟大的作品", "粉色海洋" to "最伟大的作品", "错过的烟火" to "最伟大的作品"
        ),
        "陈奕迅" to listOf(
            "白玫瑰" to "What's Going On...?", "孤独患者" to "?", "稳稳的幸福" to "稳稳的幸福", "不要说话" to "不想放手",
            "你的背包" to "Special Thanks To...", "一丝不挂" to "Time Flies", "陀飞轮" to "Time Flies", "沙龙" to "Time Flies",
            "葡萄成熟时" to "U87", "最佳损友" to "Life Continues...", "岁月如歌" to "Live For Today", "Shall We Talk" to "Shall We Dance? Shall We Talk!",
            "明年今日" to "The Line-Up", "打回原形" to "The Line-Up", "防不胜防" to "The Line-Up", "十面埋伏" to "十面埋伏",
            "人来人往" to "The Line-Up", "与我常在" to "与我常在", "天下无双" to "天下无双", "幸福摩天轮" to "幸福",
            "似水流年" to "似水流年", "今日" to "今日", "苦瓜" to "Stranger Under My Skin", "任我行" to "The Key",
            "无条件" to "无条件", "可以了" to "rice & shine", "陪你度过漫长岁月" to "陪你度过漫长岁月", "让我留在你身边" to "让我留在你身边",
            "我们" to "我们", "我想和你唱" to "我想和你唱", "孤勇者" to "孤勇者", "是但求其爱" to "是但求其爱"
        ),
        "林俊杰" to listOf(
            "编号89757" to "编号89757", "曹操" to "曹操", "不潮不用花钱" to "JJ陆", "那些你很冒险的梦" to "学不会",
            "醉赤壁" to "JJ陆", "第几个100天" to "100天", "学不会" to "学不会", "因你而在" to "因你而在",
            "不为谁而作的歌" to "和自己对话", "关键词" to "和自己对话", "当你" to "她说", "爱笑的眼睛" to "她说",
            "豆浆油条" to "第二天堂", "美人鱼" to "第二天堂", "冻结" to "第二天堂", "翅膀" to "第二天堂",
            "会读书" to "编号89757", "木乃伊" to "编号89757", "杀手" to "西界", "西界" to "西界",
            "期待爱" to "JJ陆", "发现爱" to "西界", "我还想她" to "JJ陆", "Always Online" to "JJ陆",
            "加油" to "100天", "伟大的渺小" to "伟大的渺小", "黑夜问白天" to "伟大的渺小", "交换余生" to "幸存者 Drifter",
            "幸存者" to "幸存者 Drifter", "暂时的记号" to "幸存者 Drifter", "愿与愁" to "重拾_快乐"
        ),
        "五月天" to listOf(
            "星空" to "第二人生", "我不愿让你一个人" to "第二人生", "诺亚方舟" to "第二人生", "干杯" to "第二人生",
            "拥抱" to "拥抱", "志明与春娇" to "五月天第一张创作专辑", "爱情万岁" to "爱情万岁", "憨人" to "爱情万岁",
            "人生海海" to "人生海海", "一颗苹果" to "人生海海", "彩虹" to "人生海海", "超人" to "神的孩子都在跳舞",
            "我又初恋了" to "神的孩子都在跳舞", "天使" to "神的孩子都在跳舞", "小太阳" to "神的孩子都在跳舞", "最重要的小事" to "为爱而生",
            "私奔到月球" to "为爱而生", "你不是真正的快乐" to "后青春期的诗", "后青春期的诗" to "后青春期的诗", "如烟" to "后青春期的诗",
            "生存以上生活以下" to "后青春期的诗", "三个傻瓜" to "第二人生", "OAOA" to "第二人生", "仓颉" to "第二人生",
            "伤心的人别听慢歌" to "步步", "入阵曲" to "步步", "步步" to "步步", "将军令" to "将军令",
            "派对动物" to "自传", "后来的我们" to "自传", "成名在望" to "自传", "任意门" to "自传",
            "转眼" to "自传", "我们" to "自传"
        ),
        "薛之谦" to listOf(
            "刚刚好" to "初学者", "你还要我怎样" to "几个薛之谦", "方圆几里" to "几个薛之谦", "其实" to "几个薛之谦",
            "几个你" to "几个薛之谦", "我知道你都知道" to "几个薛之谦", "伏笔" to "几个薛之谦", "为了遇见你" to "几个薛之谦",
            "我好像在哪见过你" to "初学者", "小孩" to "初学者", "动物世界" to "渡", "暧昧" to "渡",
            "高尚" to "渡", "渡" to "渡", "像风一样" to "渡", "别" to "渡",
            "一半" to "一半", "天后" to "天后", "你过得好吗" to "你过得好吗", "那是你离开了北京的生活" to "怪咖",
            "怪咖" to "怪咖", "肆无忌惮" to "肆无忌惮", "天份" to "天份", "木偶人" to "尘",
            "慢半拍" to "尘", "这么久没见" to "尘", "尘" to "尘", "陪你去流浪" to "尘",
            "纸船" to "纸船", "不爱我" to "不爱我", "洛城" to "洛城", "被人" to "被人",
            "无数" to "无数", "可" to "可", "情书" to "情书"
        ),
        "G.E.M. 邓紫棋" to listOf(
            "后会无期" to "后会无期", "多远都要在一起" to "新的心跳", "来自天堂的魔鬼" to "新的心跳", "再见" to "新的心跳",
            "你把我灌醉" to "你把我灌醉", "我要我们在一起" to "我要我们在一起", "我的秘密" to "我的秘密", "A.I.N.Y." to "18...",
            "睡公主" to "18...", "Where Did U Go" to "18...", "偶尔" to "18...", "回忆的沙漏" to "18...",
            "塞纳河" to "18...", "奇迹" to "18...", "不存在的存在" to "18...", "下一秒" to "18...",
            "一路逆风" to "新的心跳", "盲点" to "新的心跳", "单行的轨道" to "新的心跳", "瞬间" to "新的心跳",
            "画" to "新的心跳", "穿越火线" to "新的心跳", "差不多姑娘" to "差不多姑娘", "句号" to "摩天动物园",
            "透明" to "摩天动物园", "很久以后" to "摩天动物园", "依然睡公主" to "摩天动物园", "万国觉醒" to "万国觉醒",
            "超能力" to "启示录", "两个自己" to "启示录", "GLORIA" to "启示录", "少年与海" to "启示录",
            "天空没有极限" to "启示录"
        ),
        "王菲" to listOf(
            "天空" to "天空", "棋子" to "天空", "执迷不悔" to "执迷不悔", "我愿意" to "迷",
            "暧昧" to "暧昧", "矜持" to "迷", "梦中人" to "胡思乱想", "誓言" to "天空",
            "但愿人长久" to "菲靡靡之音", "笑忘书" to "寓言", "旋木" to "将爱", "将爱" to "将爱",
            "美错" to "将爱", "乘客" to "将爱", "阳宝" to "将爱", "不留" to "将爱",
            "百年孤寂" to "只爱陌生人", "开到荼蘼" to "只爱陌生人", "只爱陌生人" to "只爱陌生人", "催眠" to "只爱陌生人",
            "你快乐所以我快乐" to "王菲", "闷" to "王菲", "感情生活" to "唱游", "精彩" to "王菲",
            "女皇的新衣" to "王菲", "打错了" to "王菲", "流年" to "王菲", "夜妆" to "王菲",
            "四月雪" to "将爱", "花事了" to "将爱", "爱不可及" to "爱不可及", "清风徐来" to "清风徐来",
            "岁月" to "岁月"
        ),
        "张学友" to listOf(
            "吻别" to "吻别", "一千个伤心的理由" to "真爱", "慢慢" to "在你身边", "一路上有你" to "吻别",
            "等你等到我心痛" to "等你等到我心痛", "祝福" to "祝福", "饿狼传说" to "饿狼传说", "我等到花儿也谢了" to "这个冬天不太冷",
            "忘记你我做不到" to "忘记你我做不到", "想和你去吹吹风" to "想和你去吹吹风", "回头太难" to "祝福", "情书" to "情书",
            "她来听我的演唱会" to "走过1999", "如果这都不算爱" to "热", "心如刀割" to "走过1999", "你好毒" to "走过1999",
            "李香兰" to "梦中的你", "每天爱你多一些" to "情不禁", "你的名字我的姓氏" to "你的名字我的姓氏", "遥远的她" to "遥远的她",
            "月半弯" to "Smile", "太阳星辰" to "Jacky", "还是觉得你最好" to "爱火花", "只想一生跟你走" to "我与你",
            "旧情绵绵" to "我与你", "离开以后" to "过敏世界", "释放自己" to "释放自己", "不老的传说" to "不老的传说",
            "爱是永恒" to "不老的传说", "头发乱了" to "释放自己", "二分一幸福" to "Life Is Like A Dream", "咖啡" to "他在那里",
            "在你身边" to "在你身边", "用余生去爱" to "醒着做梦", "我醒着做梦" to "醒着做梦", "时间有泪" to "醒着做梦"
        ),
        "刘德华" to listOf(
            "冰雨" to "爱在刻骨铭心时", "爱你一万年" to "爱你一万年", "练习" to "美丽的一天", "男人哭吧不是罪" to "男人的爱",
            "天意" to "天意", "中国人" to "忘情水", "一起走过的日子" to "一起走过的日子", "谢谢你的爱" to "谢谢你的爱",
            "情感的禁区" to "情感的禁区", "今天" to "真永远", "真永远" to "真永远", "孤星泪" to "爱在刻骨铭心时",
            "都怪我" to "都怪我", "缠绵" to "谢谢你的爱", "如果你是我的传说" to "如果你是我的传说", "来生缘" to "来生缘",
            "你是我的女人" to "你是我的女人", "他的女人" to "你是我的女人", "当我遇上你" to "心蓝", "无间道" to "无间道",
            "暗里着迷" to "答案就是你", "假装" to "真情难收", "不该让你等太久" to "答案就是你", "言不由衷" to "言不由衷",
            "铁了心爱你" to "因为爱", "笨小孩" to "笨小孩", "世界第一等" to "爱在刻骨铭心时", "回家真好" to "回家真好",
            "木鱼与金鱼" to "人间爱", "十七岁" to "如果有一天", "常言道" to "常言道", "继续谈情" to "继续谈情"
        ),
        "张国荣" to listOf(
            "追" to "宠爱", "红" to "红", "左右手" to "陪你倒数", "怪你过份美丽" to "红",
            "无心睡眠" to "Summer Romance", "Monica" to "Leslie", "不羁的风" to "为你钟情", "为你钟情" to "为你钟情",
            "一片痴" to "一片痴", "侬本多情" to " Leslie", "共同渡过" to "Summer Romance", "由零开始" to "Leslie",
            "侧面" to "侧面", "黑色午夜" to "Stand Up", "暴风一族" to "侧面", "拒绝再玩" to "拒绝再玩",
            "兜风心情" to "兜风心情", "童年时" to "Salute", "似水流年" to "Salute", "今生今世" to "宠爱",
            "何去何从" to "宠爱", "谈情说爱" to "红", "有心人" to "红", "这些年来" to "这些年来",
            "路过蜻蜓" to "大热", "大热" to "大热", "我" to "大热", "玻璃之情" to "一切随风",
            "蝶变" to "一切随风", "片段" to "一切随风", "全赖有你" to "为你钟情", "始终被你吸引" to "为你钟情"
        ),
        "Beyond" to listOf(
            "喜欢你" to "秘密警察", "大地" to "秘密警察", "冷雨夜" to "现代舞台", "情人" to "乐与怒",
            "灰色轨迹" to "天若有情", "谁伴我闯荡" to "犹豫", "再见理想" to "再见理想", "岁月无声" to "现代舞台",
            "旧日的足迹" to "再见理想", "交织千个心" to "现代舞台", "无尽空虚" to "乐与怒", "可否冲破" to "乐与怒",
            "抗战二十年" to "Together", "长空" to "长空", "农民" to "继续革命", "俾面派对" to "乐与怒",
            "高温派对" to "乐与怒", "午夜怨曲" to "真的见证", "逝去日子" to "真的见证", "孤单一吻" to "亚拉伯跳舞女郎",
            "亚拉伯跳舞女郎" to "亚拉伯跳舞女郎", "现代舞台" to "现代舞台", "秘密警察" to "秘密警察", "冲开一切" to "秘密警察",
            "原谅我今天" to "Beyond IV", "与你共行" to "Beyond IV", "最后的对话" to "Beyond IV", "千金一刻" to "秘密警察",
            "玻璃箱" to "亚拉伯跳舞女郎", "随意飘荡" to "亚拉伯跳舞女郎"
        ),
        "李荣浩" to listOf(
            "老街" to "模特", "喜剧之王" to "模特", "不将就" to "有理想", "戒烟" to "嗯",
            "麻雀" to "麻雀", "爸爸妈妈" to "有理想", "作曲家" to "模特", "太坦白" to "模特",
            "都一样" to "模特", "自拍" to "模特", "哎呀" to "模特", "有一个姑娘" to "模特",
            "念念又不忘" to "嗯", "祝你幸福" to "嗯", "同根" to "嗯", "野生动物" to "野生动物",
            "流行歌曲" to "麻雀", "我看着你的时候" to "麻雀", "在一起嘛好不好" to "麻雀", "我爱你" to "麻雀",
            "山川" to "山川", "纵横四海" to "纵横四海", "乌梅子酱" to "纵横四海", "慢冷" to "纵横四海",
            "走走" to "纵横四海", "脱胎换骨" to "黑马", "另一端" to "黑马", "黑马" to "黑马"
        ),
        "毛不易" to listOf(
            "一荤一素" to "平凡的一天", "借" to "平凡的一天", "芬芳一生" to "平凡的一天", "东北民谣" to "小王",
            "呓语" to "小王", "水手" to "小王", "无问" to "无问", "不染" to "不染",
            "牧马城市" to "牧马城市", "在无风时" to "小王", "或者我拥抱你" to "小王", "深夜一角" to "小王",
            "小王" to "小王", "二零三" to "小王", "一程山路" to "小王", "等" to "小王",
            "于是没有洗头" to "幼鸟指南", "城市傍晚" to "幼鸟指南", "海上日记" to "幼鸟指南", "幼鸟指南" to "幼鸟指南",
            "若有缘由" to "幼鸟指南", "旅行家说" to "幼鸟指南", "爱啊" to "幼鸟指南", "想起他们" to "幼鸟指南",
            "冒险精神" to "冒险精神", "只在今夜" to "冒险精神", "晚安曲" to "冒险精神"
        ),
        "许嵩" to listOf(
            "有何不可" to "自定义", "清明雨上" to "自定义", "断桥残雪" to "自定义", "庐州月" to "寻雾启示",
            "灰色头像" to "寻雾启示", "城府" to "自定义", "玫瑰花的葬礼" to "自定义", "多余的解释" to "自定义",
            "认错" to "自定义", "半城烟沙" to "半城烟沙", "天龙八部之宿敌" to "天龙八部之宿敌", "惊鸿一面" to "不如吃茶去",
            "山水之间" to "不如吃茶去", "千古" to "千古", "雅俗共赏" to "青年晚报", "最佳歌手" to "青年晚报",
            "幻听" to "梦游计", "胡萝卜须" to "梦游计", "违章动物" to "梦游计", "全球变冷" to "梦游计",
            "江湖" to "江湖", "燕归巢" to "燕归巢", "蝴蝶的时间" to "蝴蝶的时间", "如约而至" to "寻宝游戏",
            "明智之举" to "寻宝游戏", "大千世界" to "寻宝游戏", "雨幕" to "雨幕", "羡慕" to "羡慕",
            "乌鸦" to "呼吸之野", "假摔" to "呼吸之野", "科幻" to "呼吸之野", "冰柜" to "呼吸之野",
            "万古" to "呼吸之野", "留香" to "呼吸之野"
        ),
        "孙燕姿" to listOf(
            "绿光" to "风筝", "我怀念的" to "逆光", "逆光" to "逆光", "第一天" to "完美的一天",
            "咕叽咕叽" to "逆光", "神奇" to "未完成", "超快感" to "孙燕姿", "爱情证书" to "孙燕姿",
            "我要的幸福" to "我要的幸福", "害怕" to "我要的幸福", "任性" to "风筝", "逃亡" to "风筝",
            "同类" to "Stefanie", "慢慢来" to "Stefanie", "奔" to "Stefanie", "未完成" to "未完成",
            "年轻无极限" to "Leave", "这一刻" to "Leave", "完美的一天" to "完美的一天", "眼泪成诗" to "完美的一天",
            "隐形人" to "完美的一天", "飘着" to "逆光", "当冬夜渐暖" to "是时候", "是时候" to "是时候",
            "克卜勒" to "克卜勒", "尚好的青春" to "克卜勒", "天使的指纹" to "克卜勒", "无限大" to "克卜勒",
            "跳舞的梵谷" to "跳舞的梵谷", "风衣" to "跳舞的梵谷", "极美" to "跳舞的梵谷", "余额" to "跳舞的梵谷",
            "样子" to "跳舞的梵谷"
        ),
        "梁静茹" to listOf(
            "可惜不是你" to "丝路", "分手快乐" to "Sunrise,我喜欢", "暖暖" to "亲亲", "小手拉大手" to "亲亲",
            "亲亲" to "亲亲", "崇拜" to "崇拜", "情歌" to "静茹&情歌", "没有如果" to "静茹&情歌",
            "爱你不是两三天" to "勇气", "燕尾蝶" to "燕尾蝶", "丝路" to "丝路", "最想环游的世界" to "闪亮的星",
            "无条件为你" to "闪亮的星", "为我好" to "美丽人生", "第三者" to "美丽人生", "美丽人生" to "美丽人生",
            "接受" to "燕尾蝶", "我是真的付出我的爱" to "她&她", "瘦瘦的" to "亲亲", "可乐戒指" to "亲亲",
            "失忆" to "亲亲", "三寸日光" to "崇拜", "别再为他流泪" to "静茹&情歌", "情歌没有告诉你" to "情歌没有告诉你",
            "你还在不在" to "情歌没有告诉你", "爱久见人心" to "爱久见人心", "偶阵雨" to "爱久见人心", "小爱情" to "爱久见人心",
            "一路两个人" to "爱久见人心", "可以的话" to "可以的话", "不翼而飞" to "我好吗", "我好吗" to "我好吗",
            "慢冷" to "我好吗", "如爱所愿" to "我好吗", "预感" to "我好吗"
        ),
        "田馥甄" to listOf(
            "寂寞寂寞就好" to "To Hebe", "你就不要想起我" to "渺小", "还是要幸福" to "My Love", "我对不起我" to "To Hebe",
            "我想我不会爱你" to "To Hebe", "无事生非" to "My Love", "渺小" to "渺小", "余波荡漾" to "日常",
            "独善其身" to "日常", "日常" to "日常", "人间烟火" to "日常", "什么" to "日常",
            "爱着爱着就永远" to "日常", "终身大事" to "日常", "皆可" to "无人知晓", "悬日" to "无人知晓",
            "讽刺的情书" to "无人知晓", "无人知晓" to "无人知晓", "先知" to "无人知晓", "现在是什么时辰了" to "现在是什么时辰了",
            "乘着无人光影的远行" to "现在是什么时辰了", "或是一首歌" to "无人知晓", "一周的朋友" to "一周的朋友"
        ),
        "周深" to listOf(
            "玫瑰与小鹿" to "玫瑰与小鹿", "化身孤岛的鲸" to "化身孤岛的鲸", "光亮" to "光亮", "达拉崩吧" to "达拉崩吧",
            "触不可及" to "触不可及", "可它爱着这个世界" to "可它爱着这个世界", "水形物语" to "水形物语", "浓情淡如你" to "浓情淡如你",
            "梅香如故" to "梅香如故", "愿得一心人" to "愿得一心人", "雪花落下" to "雪花落下", "天地为念" to "天地为念",
            "玦恋" to "玦恋", "若梦" to "若梦", "余情" to "余情", "花开忘忧" to "花开忘忧",
            "人间星河" to "人间星河", "铃芽" to "铃芽", "璀璨冒险人" to "璀璨冒险人", "浮光" to "浮光",
            "小美满" to "小美满", "少管我" to "少管我", "嗨" to "嗨", "欢颜" to "欢颜",
            "贝加尔湖畔" to "贝加尔湖畔", "随风" to "随风", "愿" to "愿", "要一起" to "要一起",
            "以无旁骛之吻" to "以无旁骛之吻"
        ),
        "李健" to listOf(
            "风吹麦浪" to "想念你", "异乡人" to "想念你", "假如爱有天意" to "李健", "一生有你" to "一生有你",
            "当你老了" to "拾光", "父亲" to "拾光", "车站" to "拾光", "向往" to "拾光",
            "抚仙湖" to "想念你", "想念你" to "想念你", "绽放" to "拾光", "似水流年" to "似水流年",
            "为你而来" to "为你而来", "心升明月" to "心升明月", "舍得" to "舍得", "故乡山川" to "故乡山川",
            "松花江" to "松花江", "超越" to "超越", "等待" to "等待", "雨后初晴" to "雨后初晴",
            "恋人" to "恋人", "沧海轻舟" to "沧海轻舟", "懂得" to "懂得", "日落之前" to "日落之前"
        ),
        "朴树" to listOf(
            "那些花儿" to "我去2000年", "白桦林" to "我去2000年", "生如夏花" to "生如夏花", "且听风吟" to "生如夏花",
            "傲慢的上校" to "我去2000年", "别，千万别" to "我去2000年", "我去2000年" to "我去2000年", "在希望的田野上" to "我去2000年",
            "妈妈，我..." to "我去2000年", "New Boy" to "我去2000年", "旅途" to "我去2000年", "我爱你再见" to "我去2000年",
            "召唤" to "我去2000年", "九月" to "我去2000年", "猎户星座" to "猎户星座", "清白之年" to "猎户星座",
            "好好地" to "猎户星座", "在木星" to "猎户星座", "狗屁青春" to "猎户星座", "送别" to "猎户星座"
        ),
        "赵雷" to listOf(
            "南方姑娘" to "赵小雷", "理想" to "赵小雷", "画" to "赵小雷", "三十岁的女人" to "赵小雷",
            "鼓楼" to "无法长大", "无法长大" to "无法长大", "玛丽" to "无法长大", "阿刁" to "无法长大",
            "八十年代的歌" to "无法长大", "少年锦时" to "赵小雷", "家乡" to "赵小雷", "北京的冬天" to "赵小雷",
            "浮游" to "无法长大", "人家" to "无法长大", "背影" to "无法长大", "小屋" to "无法长大",
            "不开的唇" to "无法长大", "窑上路" to "无法长大", "再见北京" to "无法长大", "彩虹下面" to "彩虹下面",
            "十九岁" to "署前街少年", "小人物" to "署前街少年", "署前街少年" to "署前街少年", "我记得" to "署前街少年",
            "船长" to "署前街少年"
        ),
        "李宗盛" to listOf(
            "凡人歌" to "生命中的精灵", "漂洋过海来看你" to "理性与感性", "爱的代价" to "爱的代价", "当爱已成往事" to "霸王别姬",
            "鬼迷心窍" to "滚石九大天王", "领悟" to "领悟", "梦醒时分" to "梦醒时分", "我是一只小小鸟" to "我是一只小小鸟",
            "真心英雄" to "真心英雄", "最近比较烦" to "最近比较烦", "你走你的路" to "你走你的路", "问" to "问",
            "寂寞难耐" to "生命中的精灵", "生命中的精灵" to "生命中的精灵", "希望" to "希望", "远行" to "远行",
            "和自己赛跑的人" to "生命中的精灵", "你像个孩子" to "生命中的精灵", "匆匆" to "匆匆", "新写的旧歌" to "新写的旧歌",
            "给自己的歌" to "给自己的歌", "晚婚" to "晚婚", "底细" to "底细", "因为单身的缘故" to "因为单身的缘故"
        ),
        "罗大佑" to listOf(
            "童年" to "童年", "光阴的故事" to "之乎者也", "恋曲1990" to "爱人同志", "恋曲1980" to "之乎者也",
            "鹿港小镇" to "之乎者也", "未来主人翁" to "未来的主人翁", "亚细亚的孤儿" to "未来的主人翁", "现象七十二变" to "未来的主人翁",
            "皇后大道东" to "皇后大道东", "东方之珠" to "皇后大道东", "滚滚红尘" to "滚滚红尘", "追梦人" to "追梦人",
            "你的样子" to "爱人同志", "海上花" to "海上花", "船歌" to "衣锦还乡", "乡愁四韵" to "之乎者也",
            "之乎者也" to "之乎者也", "小妹" to "之乎者也", "穿过你的黑发的我的手" to "家", "野百合也有春天" to "野百合也有春天",
            "是否" to "之乎者也", "闪亮的日子" to "闪亮的日子", "告别的年代" to "告别的年代", "爱人同志" to "爱人同志",
            "沉默的表示" to "爱人同志"
        ),
        "伍佰 & China Blue" to listOf(
            "Last Dance" to "爱情的尽头", "爱情的尽头" to "爱情的尽头", "被动" to "浪人情歌", "白鸽" to "白鸽",
            "世界第一等" to "世界第一等", "你是我的花朵" to "你是我的花朵", "痛哭的人" to "浪人情歌", "牵挂" to "浪人情歌",
            "与你到永久" to "浪人情歌", "心爱的再会啦" to "树枝孤鸟", "树枝孤鸟" to "树枝孤鸟", "煞到你" to "树枝孤鸟",
            "上帝救救我" to "白鸽", "钢铁男子" to "白鸽", "破碎的收音机" to "白鸽", "纯真年代" to "纯真年代",
            "返去故乡" to "树枝孤鸟", "无声的所在" to "树枝孤鸟", "钉子花" to "钉子花", "蹦孔" to "钉子花",
            "让水倒流" to "让水倒流", "风平浪静" to "让水倒流"
        ),
        "陶喆" to listOf(
            "飞机场的10:30" to "David Tao", "流沙" to "David Tao", "找自己" to "I'm OK", "黑色柳丁" to "黑色柳丁",
            "月亮代表谁的心" to "黑色柳丁", "就是爱你" to "太平盛世", "爱我还是他" to "太平盛世", "Susan说" to "太平盛世",
            "寂寞的季节" to "Ultrasound", "太美丽" to "太美丽", "今天你要嫁给我" to "太美丽", "忘不了" to "太美丽",
            "彩虹" to "黑色柳丁", "沙滩" to "David Tao", "天天" to "I'm OK", "十七岁" to "I'm OK",
            "望春风" to "David Tao", "夜来香" to "David Tao", "她的歌" to "太平盛世", "似曾相识" to "太美丽",
            "你的歌" to "69乐章", "那个女孩" to "69乐章", "一念之间" to "再见你好吗", "好好说再见" to "再见你好吗",
            "圣诞之吻" to "再见你好吗"
        ),
        "王力宏" to listOf(
            "龙的传人" to "王力宏", "心跳" to "心·跳", "改变自己" to "改变自己", "我们的歌" to "改变自己",
            "你不知道的事" to "十八般武艺", "落叶归根" to "改变自己", "需要人陪" to "十八般武艺", "依然爱你" to "十八般武艺",
            "火力全开" to "火力全开", "盖世英雄" to "盖世英雄", "花田错" to "盖世英雄", "在梅边" to "盖世英雄",
            "心中的日月" to "心中的日月", "竹林深处" to "心中的日月", "公转自转" to "公转自转", "爱你等于爱自己" to "公转自转",
            "不可能错过你" to "不可能错过你", "流泪手心" to "不可能错过你", "Julia" to "公转自转", "情敌贝多芬" to "情敌贝多芬",
            "白纸" to "白纸", "两个人不等于我们" to "不可思议", "第一个清晨" to "盖世英雄", "你是我心内的一首歌" to "改变自己",
            "柴米油盐酱醋茶" to "十八般武艺", "伯牙绝弦" to "十八般武艺", "缘分一道桥" to "缘分一道桥", "天地龙鳞" to "天地龙鳞",
            "想见就能相见" to "想见就能相见", "一个" to "一个"
        ),
        "林宥嘉" to listOf(
            "残酷月光" to "神秘嘉宾", "你是我的眼" to "神秘嘉宾", "浪费" to "大小说家", "傻子" to "大小说家",
            "天真有邪" to "今日营业中", "兜圈" to "今日营业中", "自然醒" to "美妙生活", "想自由" to "美妙生活",
            "神秘嘉宾" to "神秘嘉宾", "伯乐" to "神秘嘉宾", "感官/世界" to "感官/世界", "看见什么吃什么" to "感官/世界",
            "唐人街" to "感官/世界", "我总是一个人在练习一个人" to "美妙生活", "晚安" to "美妙生活", "美妙生活" to "美妙生活",
            "越反越爱" to "大小说家", "大小说家" to "大小说家", "勉强幸福" to "大小说家", "我已经敢想你" to "今日营业中",
            "坏与更坏" to "今日营业中", "少女" to "少女", "别让我走" to "别让我走", "完" to "完"
        ),
        "杨丞琳" to listOf(
            "暧昧" to "暧昧", "带我走" to "半熟宣言", "左边" to "半熟宣言", "缺氧" to "任意门",
            "匿名的好友" to "Rainie & Love", "青春斗" to "Rainie & Love", "过敏" to "Rainie & Love", "理想情人" to "暧昧",
            "单眼皮" to "暧昧", "习惯" to "暧昧", "不见" to "暧昧", "懂我" to "半熟宣言",
            "勇敢很好" to "想幸福的人", "想幸福的人" to "想幸福的人", "忘了" to "想幸福的人", "天使之翼" to "天使之翼",
            "点水" to "双丞戏", "失忆的金鱼" to "双丞戏", "其实我们值得幸福" to "双丞戏", "年轮说" to "年轮说",
            "观众" to "年轮说", "删拾" to "删·拾 以后", "节日快乐" to "删·拾 以后", "我不认识你" to "删·拾 以后",
            "漂流浴室" to "删·拾 以后", "像是一颗星星" to "删·拾 以后", "可爱" to "Like a Star", "Bad Lady" to "Bad Lady",
            "房间里的大象" to "房间里的大象"
        ),
        "蔡依林" to listOf(
            "日不落" to "特务J", "舞娘" to "舞娘", "爱情三十六计" to "城堡", "倒带" to "城堡",
            "看我72变" to "看我72变", "说爱你" to "看我72变", "柠檬草的味道" to "城堡", "海盗" to "城堡",
            "布拉格广场" to "看我72变", "骑士精神" to "看我72变", "许愿池的希腊少女" to "J-Game", "野蛮游戏" to "J-Game",
            "马德里不思议" to "舞娘", "Mr.Q" to "舞娘", "特务J" to "特务J", "爱无赦" to "特务J",
            "大艺术家" to "Muse", "玫瑰少年" to "Ugly Beauty", "怪美的" to "Ugly Beauty", "倒流" to "Ugly Beauty",
            "脑公" to "Ugly Beauty", "甜秘密" to "Ugly Beauty", "你也有今天" to "Ugly Beauty", "红衣女孩" to "Ugly Beauty",
            "消极掰" to "Ugly Beauty", "亲爱的对象" to "亲爱的对象", "都没差" to "都没差", "美人计" to "Myself",
            "玩爱之徒" to "Myself", "第三人称" to "Muse", "我" to "Muse"
        ),
        "张惠妹" to listOf(
            "听海" to "Bad Boy", "记得" to "真实", "姐妹" to "姐妹", "三天三夜" to "我可以抱你吗？爱人",
            "我可以抱你吗" to "我可以抱你吗？爱人", "剪爱" to "姐妹", "原来你什么都不要" to "姐妹", "解脱" to "姐妹",
            "哭不出来" to "Bad Boy", "别在伤口撒盐" to "我可以抱你吗？爱人", "站在高岗上" to "牵手", "牵手" to "牵手",
            "给我感觉" to "我可以抱你吗？爱人", "我要快乐" to "我要快乐？", "人质" to "我要快乐？", "如果你也听说" to "STAR",
            "火" to "阿密特", "掉了" to "阿密特", "开门见山" to "阿密特", "彩虹" to "阿密特",
            "血腥爱情故事" to "阿密特2", "母系社会" to "阿密特2", "连名带姓" to "偷故事的人", "偷故事的人" to "偷故事的人",
            "身后" to "偷故事的人", "缓缓" to "偷故事的人", "离别总是那么突然" to "离别总是那么突然", "这样你还要爱我吗" to "偏执面"
        ),
        "莫文蔚" to listOf(
            "阴天" to "You Can", "他不爱我" to "我要说", "广岛之恋" to "做自己", "电台情歌" to "做自己",
            "盛夏的果实" to "Karen More", "爱情" to "我要说", "忽然之间" to "就是莫文蔚", "外面的世界" to "回蔚",
            "如果没有你" to "如果没有你", "单人房双人床" to "i", "爱" to "i", "宝贝" to "宝贝",
            "不散不见" to "不散不见", "看看" to "不散不见", "当你老了" to "不散不见", "境外" to "我们在中场相遇",
            "完美的孤独" to "我们在中场相遇", "心领神会" to "我们在中场相遇", "呼吸有害" to "呼吸有害", "这世界那么多人" to "这世界那么多人"
        ),
        "刘若英" to listOf(
            "为爱痴狂" to "少女小渔的美丽与哀愁", "原来你也在这里" to "我的失败与伟大", "一辈子的孤单" to "Love and the City", "当爱在靠近" to "Love and the City",
            "我等你" to "我等你", "分开旅行" to "我的失败与伟大", "听说" to "听说", "亲爱的路人" to "亲爱的路人",
            "幸福就是" to "亲爱的路人", "我们没有在一起" to "在一起", "我不想念" to "在一起", "继续给十五岁的自己" to "在一起",
            "念念" to "我要你好好的", "我要你好好的" to "我要你好好的", "透明" to "我要你好好的", "我的敌人" to "我要你好好的",
            "所有相爱的人啊" to "所有相爱的人啊"
        ),
        "张信哲" to listOf(
            "爱如潮水" to "心事", "过火" to "宽容", "信仰" to "信仰", "别怕我伤心" to "等待",
            "宽容" to "宽容", "白月光" to "下一个永远", "有一点动心" to "等待", "爱就一个字" to "我好想",
            "从开始到现在" to "从开始到现在", "不要对他说" to "宽容", "难以抗拒你容颜" to "知道", "太想爱你" to "梦想",
            "用情" to "挚爱", "做你的男人" to "做你的男人", "说谎" to "做你的男人", "空出来的时间" to "空出来的时间",
            "爱你没错" to "还爱", "牡丹忧" to "牡丹忧", "拾慌" to "拾慌", "永恒的印记" to "永恒的印记"
        ),
        "张韶涵" to listOf(
            "隐形的翅膀" to "潘朵拉", "欧若拉" to "欧若拉", "寓言" to "Over The Rainbow", "遗失的美好" to "海豚湾恋人",
            "亲爱的那不是爱情" to "Ang 5.0", "不想懂得" to "Ang 5.0", "口袋的天空" to "潘朵拉", "梦里花" to "梦里花",
            "淋雨一直走" to "有形的翅膀", "有形的翅膀" to "有形的翅膀", "潘朵拉" to "潘朵拉", "快乐崇拜" to "欧若拉",
            "香水百合" to "潘朵拉", "呐喊" to "Over The Rainbow", "复活节" to "欧若拉", "白白的" to "第5季",
            "看得最远的地方" to "第5季", "如果的事" to "欧若拉", "真的" to "Over The Rainbow", "引路的风筝" to "引路的风筝"
        ),
        "杨宗纬" to listOf(
            "洋葱" to "鸽子", "凉凉" to "三生三世十里桃花", "其实都没有" to "初爱", "空白格" to "原色",
            "那个男人" to "原色", "一次就好" to "夏洛特烦恼", "初爱" to "初爱", "我变了我没变" to "我变了我没变",
            "流浪记" to "鸽子", "让" to "原色", "忘了我" to "初爱", "想对你说" to "初爱",
            "这一路走来" to "初爱", "底细" to "原色", "最爱" to "原色", "星" to "星",
            "越过山丘" to "越过山丘", "红尘来去一场梦" to "红尘来去一场梦", "人质" to "鸽子", "可惜不是你" to "鸽子"
        ),
        "萧敬腾" to listOf(
            "王妃" to "王妃", "怎么说我不爱你" to "王妃", "海芋恋" to "萧敬腾", "新不了情" to "萧敬腾",
            "王子的新衣" to "萧敬腾", "会痛的石头" to "王妃", "阿飞的小蝴蝶" to "王妃", "疼爱" to "王妃",
            "收藏" to "萧敬腾", "原谅我" to "萧敬腾", "只能想念你" to "狂想曲", "福尔摩斯" to "狂想曲",
            "以爱之名" to "以爱之名", "让我为你唱首歌" to "以爱之名", "吻我吧" to "The Song", "彼得潘" to "The Song",
            "善男信女" to "王妃", "奋不顾身" to "以爱之名", "爱过了头" to "以爱之名"
        ),
        "张杰" to listOf(
            "这，就是爱" to "这，就是爱", "逆战" to "逆战", "天下" to "明天过后", "明天过后" to "明天过后",
            "勿忘心安" to "明天过后", "最美的太阳" to "最美的太阳", "北斗星的爱" to "第一张", "第一夫人" to "最接近天堂的地方",
            "三生三世" to "三生三世十里桃花", "剑心" to "古剑奇谭", "燕归巢" to "燕归巢", "剑伤" to "古剑奇谭",
            "一念之间" to "一念之间", "只要平凡" to "我不是药神", "少年中国说" to "少年中国说", "雪龙吟" to "雪龙吟",
            "龙吟" to "龙吟", "听" to "听", "外南街1982" to "外南街1982", "辞海" to "辞海",
            "万物不如你" to "万物不如你"
        ),
        "汪苏泷" to listOf(
            "有点甜" to "万有引力", "不分手的恋爱" to "好安静", "万有引力" to "万有引力", "三国杀" to "好安静",
            "苦笑" to "弗斯特", "小星星" to "慢慢懂", "专属味道" to "弗斯特", "巴赫旧约" to "弗斯特",
            "后会无期" to "不良少年", "晴" to "万有引力", "第一首情歌" to "万有引力", "大好时光" to "传世乐章",
            "年轮" to "花千骨", "一笑倾城" to "微微一笑很倾城", "那个男孩" to "夏至未至", "耿" to "耿",
            "不服" to "克制凶猛", "无名之辈" to "无名之辈", "我想念" to "我想念", "藏星" to "藏星",
            "就让这大雨全都落下" to "21世纪罗曼史", "告别前要跳舞" to "21世纪罗曼史"
        ),
        "华晨宇" to listOf(
            "烟火里的尘埃" to "卡西莫多的礼物", "齐天" to "齐天", "我管你" to "异类", "异类" to "异类",
            "国王与乞丐" to "异类", "微光" to "卡西莫多的礼物", "寻" to "寻", "巨鹿" to "巨鹿",
            "寒鸦少年" to "寒鸦少年", "好想爱这个世界啊" to "好想爱这个世界啊", "疯人院" to "新世界", "七重人格" to "新世界",
            "斗牛" to "新世界", "新世界" to "新世界", "你要相信这不是最后一天" to "你要相信这不是最后一天", "向阳而生" to "希忘Hope",
            "小镇里的花" to "希忘Hope", "飞行模式" to "希忘Hope", "花落时相遇" to "希忘Hope", "普通到不普通的人生" to "普通到不普通的人生"
        ),
        "周传雄" to listOf(
            "黄昏" to "transfer", "寂寞沙洲冷" to "星空下的传说", "记事本" to "Transfer", "男人海洋" to "男人海洋",
            "冬天的秘密" to "恋人创世纪", "青花" to "蓝色土耳其", "关不上的窗" to "恋人创世纪", "我的心太乱" to "我的心太乱",
            "暖风" to "Transfer", "蓝色土耳其" to "蓝色土耳其", "弱水三千" to "时不知归", "快乐练习曲" to "快乐练习曲",
            "有没有一首歌会让你想起我" to "我在身边", "再见北极雪" to "星空下的传说", "灵药" to "时不知归", "樱吹雪" to "时不知归",
            "时不知归" to "时不知归", "今宵酒醒何处" to "今宵酒醒何处"
        ),
        "张宇" to listOf(
            "雨一直下" to "雨一直下", "月亮惹的祸" to "月亮·太阳", "用心良苦" to "用心良苦", "一言难尽" to "一言难尽",
            "囚鸟" to "雨一直下", "小小的太阳" to "月亮·太阳", "曲终人散" to "用心良苦", "趁早" to "雨一直下",
            "给你们" to "雨一直下", "走样" to "一言难尽", "消息" to "消息", "圆谎" to "月亮·太阳",
            "一个人的天荒地老" to "消息", "大女人" to "雨一直下", "单恋一枝花" to "月亮·太阳", "割心" to "割心",
            "最勇敢的季节" to "最勇敢的季节"
        ),
        "任贤齐" to listOf(
            "心太软" to "心太软", "伤心太平洋" to "爱像太平洋", "对面的女孩看过来" to "爱像太平洋", "任逍遥" to "爱像太平洋",
            "天涯" to "为爱走天涯", "兄弟" to "兄弟", "死不了" to "为爱走天涯", "小雪" to "为爱走天涯",
            "还有我" to "为爱走天涯", "我是一只鱼" to "爱像太平洋", "花太香" to "飞鸟", "飞鸟" to "飞鸟",
            "沧海一声笑" to "笑傲江湖", "浪花一朵朵" to "为爱走天涯", "春天花会开" to "为爱走天涯", "依靠" to "依靠",
            "一个男人的眼泪" to "心太软", "橘子香水" to "为爱走天涯"
        ),
        "郑智化" to listOf(
            "水手" to "私房歌", "星星点灯" to "星星点灯", "堕落天使" to "堕落天使", "游戏人间" to "游戏人间",
            "年轻时代" to "年轻时代", "别哭我最爱的人" to "单身逃亡", "三十三块" to "游戏人间", "麻花辫子" to "私房歌",
            "南台湾" to "私房歌", "蜗牛的家" to "游戏人间", "我这样的男人" to "堕落天使", "英雄之歌" to "游戏人间",
            "让风吹" to "私房歌", "你的生日" to "堕落天使"
        ),
        "陈慧娴" to listOf(
            "千千阙歌" to "永远是你的朋友", "飘雪" to "归来吧", "红茶馆" to "归来吧", "傻女" to "娴情",
            "人生何处不相逢" to "秋色", "夜机" to "永远是你的朋友", "跳舞街" to "反叛", "逝去的诺言" to "故事的感觉",
            "花店" to "花店", "归来吧" to "归来吧", "月亮" to "归来吧", "今天的爱人是谁" to "今天的爱人是谁",
            "留恋" to "留恋", "我爱你" to "Welcome Back"
        ),
        "李克勤" to listOf(
            "月半小夜曲" to "命运符号", "护花使者" to "破晓时份", "红日" to "红日", "一生不变" to "Purple Dream",
            "旧欢如梦" to "破晓时份", "深深深" to "此情此境", "大会堂演奏厅" to "李克勤演奏厅", "我不会唱歌" to "Custom Made",
            "合久必婚" to "Smart I.D.", "花落谁家" to "演奏厅", "天水·围城" to "天水·围城", "纸牌屋" to "纸牌屋",
            "一个都不能少" to "一个都不能少", "格林童话" to "格林童话"
        ),
        "谭咏麟" to listOf(
            "朋友" to "暴风女神Lorelei", "讲不出再见" to "梦幻的笑容", "一生中最爱" to "神话1991", "爱情陷阱" to "爱情陷阱",
            "爱在深秋" to "爱的根源", "水中花" to "拥抱", "半梦半醒" to "半梦半醒之间", "雾之恋" to "雾之恋",
            "迟来的春天" to "迟来的春天", "幻影" to "雾之恋", "谁可改变" to "雾之恋", "无言感激" to "第一滴泪",
            "Don't Say Goodbye" to "忘不了您", "卡拉永远OK" to "梦幻舞台"
        ),
        "梅艳芳" to listOf(
            "女人花" to "女人花", "似是故人来" to "The Legend of Pop Queen", "亲密爱人" to "亲密爱人", "一生爱你千百回" to "女人花",
            "夕阳之歌" to "In Brasil", "胭脂扣" to "胭脂扣", "坏女孩" to "坏女孩", "将冰山劈开" to "坏女孩",
            "蔓珠莎华" to "似水流年", "似水流年" to "似水流年", "心债" to "心债", "孤身走我路" to "坏女孩",
            "Stand By Me" to "梦姬"
        ),
        "叶倩文" to listOf(
            "潇洒走一回" to "潇洒走一回", "祝福" to "祝福", "选择" to "选择", "真心真意过一生" to "真心真意过一生",
            "曾经心疼" to "离开情人的日子", "焚心以火" to "珍重", "珍重" to "珍重", "秋去秋来" to "秋去秋来",
            "零时十分" to "零时十分", "黎明不要来" to "倩女幽魂", "晚风" to "珍重", "甜言蜜语" to "甜言蜜语",
            "女人的弱点" to "女人的弱点"
        ),
        "林忆莲" to listOf(
            "至少还有你" to "林忆莲's", "伤痕" to "Love, Sandy", "为你我受冷风吹" to "Love, Sandy", "夜太黑" to "夜太黑",
            "听说爱情回来过" to "Love, Sandy", "爱上一个不回家的人" to "爱上一个不回家的人", "不必在乎我是谁" to "不必在乎我是谁", "当爱已成往事" to "霸王别姬",
            "铿锵玫瑰" to "铿锵玫瑰", "为你我受冷风吹" to "Love, Sandy", "灰色" to "灰色", "依然" to "依然",
            "都市触觉" to "都市触觉", "疯了" to "疯了", "盖亚" to "盖亚", "无言" to "无言"
        ),
        "王杰" to listOf(
            "一场游戏一场梦" to "一场游戏一场梦", "不浪漫罪名" to "万岁", "忘了你忘了我" to "忘了你忘了我", "安妮" to "一场游戏一场梦",
            "英雄泪" to "英雄泪", "谁明浪子心" to "谁明浪子心", "是否我真的一无所有" to "是否我真的一无所有", "几分伤心几分痴" to "故事的角色",
            "伤心1999" to "伤心1999", "说谎的爱人" to "谁明浪子心", "回家" to "回家", "封锁我一生" to "封锁我一生",
            "为了爱梦一生" to "为了爱梦一生", "红尘有你" to "红尘有你", "我" to "我"
        ),
        "齐秦" to listOf(
            "大约在冬季" to "冬雨", "外面的世界" to "冬雨", "狼" to "狼", "不让我的眼泪陪我过夜" to "丝路",
            "夜夜夜夜" to "丝路", "往事随风" to "痛并快乐着", "无情的雨无情的你" to "无情的雨无情的你", "原来的我" to "狼",
            "冬雨" to "冬雨", "花祭" to "狼", "九个太阳" to "狼", "垭口" to "狼",
            "思念是一种病" to "纪念日", "爱情宣言" to "爱情宣言", "悬崖" to "丝路"
        ),
        "赵传" to listOf(
            "我是一只小小鸟" to "我是一只小小鸟", "我很丑可是我很温柔" to "我很丑可是我很温柔", "爱要怎么说出口" to "约定",
            "勇敢一点" to "勇敢一点", "我终于失去了你" to "我终于失去了你", "你如何还能这样温柔" to "我很丑可是我很温柔", "请不要在别人的肩上哭泣" to "我很丑可是我很温柔",
            "快乐似神仙" to "约定", "给所有知道我名字的人" to "我是一只小小鸟", "沉默的羔羊" to "约定", "那个傻瓜爱过你" to "那个傻瓜爱过你"
        ),
        "小虎队" to listOf(
            "爱" to "爱", "青苹果乐园" to "逍遥游", "蝴蝶飞呀" to "爱", "红蜻蜓" to "红蜻蜓",
            "再见" to "再见", "祝你一路顺风" to "祝你一路顺风", "星星的约会" to "星星的约会", "逍遥游" to "逍遥游",
            "男孩不哭" to "男孩不哭", "放心去飞" to "再见", "庸人自扰" to "庸人自扰", "快乐的感觉永远一样" to "快乐的感觉永远一样"
        ),
        "草蜢" to listOf(
            "失恋阵线联盟" to "失恋阵线联盟", "宝贝对不起" to "宝贝对不起", "半点心" to "Grasshopper", "忘情森巴舞" to "忘情森巴舞",
            "限时专送ABC" to "限时专送", "一起冲" to "一起冲", "Lonely" to "Lonely", "暗恋的代价" to "暗恋的代价"
        ),
        "陈百强" to listOf(
            "偏偏喜欢你" to "偏偏喜欢你", "一生何求" to "一生何求", "今宵多珍重" to "今宵多珍重", "涟漪" to "涟漪",
            "等" to "等", "深爱着你" to "深爱着你", "烟雨凄迷" to "烟雨凄迷", "喝采" to "喝采",
            "一生不可自决" to "一生不可自决", "念亲恩" to "念亲恩", "有了你" to "有了你", "摘星" to "摘星"
        ),
        "林子祥" to listOf(
            "男儿当自强" to "Lam", "真的汉子" to "生命之曲", "敢爱敢做" to "花街70号", "分分钟需要你" to "摩登土佬",
            "在水中央" to "一个人", "每一个晚上" to "创作歌集", "千亿个夜晚" to "千亿个夜晚", "十分十二寸" to "十分十二寸",
            "海市蜃楼" to "海市蜃楼", "谁能明白我" to "最爱", "追忆" to "EMI", "长路漫漫伴你闯" to "长路漫漫伴你闯"
        ),
        "许冠杰" to listOf(
            "沧海一声笑" to "许冠杰", "半斤八两" to "半斤八两", "浪子心声" to "半斤八两", "铁塔凌云" to "鬼马双星",
            "天才白痴梦" to "天才与白痴", "沉默是金" to "Sam & Friends", "急流勇退" to "急流勇退", "梨涡浅笑" to "半斤八两",
            "财神到" to "财神到", "学生哥" to "半斤八两"
        ),
        "达明一派" to listOf(
            "石头记" to "石头记", "禁色" to "石头记", "你还爱我吗" to "你还爱我吗", "天花乱坠" to "意难平",
            "今天应该很高兴" to "神经", "忘记他是她" to "意难平", "马路天使" to "石头记", "一个人在途上" to "你还爱我吗"
        ),
        "Taylor Swift" to listOf(
            "Love Story" to "Fearless", "You Belong With Me" to "Fearless", "Shake It Off" to "1989", "Blank Space" to "1989",
            "Style" to "1989", "Bad Blood" to "1989", "Wildest Dreams" to "1989", "Look What You Made Me Do" to "Reputation",
            "Delicate" to "Reputation", "Lover" to "Lover", "You Need To Calm Down" to "Lover", "The Man" to "Lover",
            "Cardigan" to "Folklore", "Exile" to "Folklore", "Willow" to "Evermore", "Anti-Hero" to "Midnights",
            "Lavender Haze" to "Midnights", "Karma" to "Midnights", "Cruel Summer" to "Lover", "Fortnight" to "The Tortured Poets Department"
        ),
        "Ed Sheeran" to listOf(
            "Shape of You" to "Divide", "Perfect" to "Divide", "Thinking Out Loud" to "Multiply", "Photograph" to "Multiply",
            "Castle on the Hill" to "Divide", "Galway Girl" to "Divide", "Happier" to "Divide", "Bad Habits" to "Equals",
            "Shivers" to "Equals", "The A Team" to "Plus", "Lego House" to "Plus", "I See Fire" to "The Hobbit",
            "Eyes Closed" to "Subtract", "Boat" to "Subtract"
        ),
        "Adele" to listOf(
            "Rolling in the Deep" to "21", "Someone Like You" to "21", "Set Fire to the Rain" to "21", "Rumour Has It" to "21",
            "Hello" to "25", "When We Were Young" to "25", "Send My Love" to "25", "Easy On Me" to "30",
            "Oh My God" to "30", "Skyfall" to "Skyfall", "Chasing Pavements" to "19", "Hometown Glory" to "19",
            "Make You Feel My Love" to "19", "I Drink Wine" to "30"
        ),
        "Coldplay" to listOf(
            "Yellow" to "Parachutes", "Fix You" to "X&Y", "The Scientist" to "A Rush of Blood to the Head", "Clocks" to "A Rush of Blood to the Head",
            "Viva La Vida" to "Viva la Vida", "Paradise" to "Mylo Xyloto", "Adventure of a Lifetime" to "A Head Full of Dreams", "Hymn for the Weekend" to "A Head Full of Dreams",
            "Something Just Like This" to "Memories...Do Not Open", "A Sky Full of Stars" to "Ghost Stories", "Magic" to "Ghost Stories", "Higher Power" to "Music of the Spheres",
            "My Universe" to "Music of the Spheres", "Yellow" to "Parachutes"
        ),
        "Maroon 5" to listOf(
            "Sugar" to "V", "Moves Like Jagger" to "Hands All Over", "Payphone" to "Overexposed", "One More Night" to "Overexposed",
            "Girls Like You" to "Red Pill Blues", "Memories" to "Jordi", "She Will Be Loved" to "Songs About Jane", "This Love" to "Songs About Jane",
            "Sunday Morning" to "Songs About Jane", "Animals" to "V", "Maps" to "V", "Cold" to "Red Pill Blues"
        ),
        "Bruno Mars" to listOf(
            "Just the Way You Are" to "Doo-Wops & Hooligans", "Grenade" to "Doo-Wops & Hooligans", "The Lazy Song" to "Doo-Wops & Hooligans", "Locked Out of Heaven" to "Unorthodox Jukebox",
            "When I Was Your Man" to "Unorthodox Jukebox", "Treasure" to "Unorthodox Jukebox", "Uptown Funk" to "Uptown Special", "24K Magic" to "24K Magic",
            "That's What I Like" to "24K Magic", "Finesse" to "24K Magic", "Talking to the Moon" to "Doo-Wops & Hooligans", "It Will Rain" to "The Twilight Saga"
        ),
        "Justin Bieber" to listOf(
            "Baby" to "My World 2.0", "Sorry" to "Purpose", "Love Yourself" to "Purpose", "What Do You Mean?" to "Purpose",
            "Company" to "Purpose", "Peaches" to "Justice", "Ghost" to "Justice", "Stay" to "Stay",
            "Let Me Love You" to "Encore", "Beauty and a Beat" to "Believe", "Boyfriend" to "Believe", "As Long As You Love Me" to "Believe"
        ),
        "Billie Eilish" to listOf(
            "Bad Guy" to "When We All Fall Asleep", "Ocean Eyes" to "Don't Smile at Me", "Lovely" to "Lovely", "When the Party's Over" to "When We All Fall Asleep",
            "Bury a Friend" to "When We All Fall Asleep", "Everything I Wanted" to "Everything I Wanted", "Therefore I Am" to "Happier Than Ever", "Happier Than Ever" to "Happier Than Ever",
            "What Was I Made For?" to "Barbie", "Birds of a Feather" to "Hit Me Hard and Soft", "Lunch" to "Hit Me Hard and Soft"
        ),
        "The Weeknd" to listOf(
            "Blinding Lights" to "After Hours", "Save Your Tears" to "After Hours", "Starboy" to "Starboy", "The Hills" to "Beauty Behind the Madness",
            "Can't Feel My Face" to "Beauty Behind the Madness", "Earned It" to "Fifty Shades of Grey", "Die For You" to "Starboy", "I Feel It Coming" to "Starboy",
            "Call Out My Name" to "My Dear Melancholy", "Take My Breath" to "Dawn FM", "Creepin'" to "Heroes & Villains"
        ),
        "Queen" to listOf(
            "Bohemian Rhapsody" to "A Night at the Opera", "We Will Rock You" to "News of the World", "We Are the Champions" to "News of the World", "Don't Stop Me Now" to "Jazz",
            "Somebody to Love" to "A Day at the Races", "Love of My Life" to "A Night at the Opera", "Another One Bites the Dust" to "The Game", "Under Pressure" to "Hot Space",
            "Radio Ga Ga" to "The Works", "I Want to Break Free" to "The Works"
        ),
        "The Beatles" to listOf(
            "Hey Jude" to "Hey Jude", "Let It Be" to "Let It Be", "Yesterday" to "Help!", "Come Together" to "Abbey Road",
            "Something" to "Abbey Road", "Here Comes the Sun" to "Abbey Road", "Help!" to "Help!", "Twist and Shout" to "Please Please Me",
            "A Hard Day's Night" to "A Hard Day's Night", "All You Need Is Love" to "Magical Mystery Tour", "Imagine" to "Imagine", "Ob-La-Di, Ob-La-Da" to "The White Album"
        ),
        "Michael Jackson" to listOf(
            "Billie Jean" to "Thriller", "Beat It" to "Thriller", "Thriller" to "Thriller", "Bad" to "Bad",
            "Smooth Criminal" to "Bad", "Man in the Mirror" to "Bad", "Black or White" to "Dangerous", "Remember the Time" to "Dangerous",
            "Heal the World" to "Dangerous", "You Are Not Alone" to "HIStory", "Earth Song" to "HIStory", "They Don't Care About Us" to "HIStory"
        )
    )

    val TRACKS: List<Track> = listOf(
        t("起风了", "买辣椒也用券", "起风了", 281, "109951163699673355"),
        t("海阔天空", "Beyond", "乐与怒", 325, "109951163984013003"),
        t("晴天", "周杰伦", "叶惠美", 269, "109951172952456016"),
        t("后来", "刘若英", "我等你", 341, "109951163351825356"),
        t("夜空中最亮的星", "逃跑计划", "世界", 252, "109951168111472442"),
        t("平凡之路", "朴树", "猎户星座", 300, "18885211718782327"),
        t("成都", "赵雷", "无法长大", 328, "109951174184968965"),
        t("光年之外", "G.E.M. 邓紫棋", "光年之外", 235, "18587244069235039"),
        t("红豆", "王菲", "唱游", 276, "109951171530948990"),
        t("晚安", "颜人中", "晚安", 222, "109951170473693123"),
        t("富士山下", "陈奕迅", "What's Going On...?", 259, "109951171844247587"),
        t("突然好想你", "五月天", "后青春期的诗", 356, "109951168163397768"),
        t("稻香", "周杰伦", "魔杰座", 223, "109951172952453654"),
        t("演员", "薛之谦", "绅士", 261, "109951168707343730"),
        t("消愁", "毛不易", "平凡的一天", 286, "109951163350929740"),
        t("慢慢喜欢你", "莫文蔚", "我们在中场相遇", 242, "109951165958895028"),
        t("匆匆那年", "王菲", "匆匆那年", 235, "2542070884980240"),
        t("画心", "张靓颖", "画心", 272, "18923694625814745"),
        t("好久不见", "陈奕迅", "认了吧", 250, "109951174340131099"),
        t("一生所爱", "卢冠廷", "齐天周大圣之西游双记", 305, "109951171875226384"),
        t("海底", "一支榴莲", "海底", 255, "109951164799337803"),
        t("云烟成雨", "房东的猫", "云烟成雨", 262, "109951163046050093"),
        t("漠河舞厅", "柳爽", "漠河舞厅", 311, "109951165029361219"),
        t("孤勇者", "陈奕迅", "孤勇者", 256, "109951171836610847"),
        t("如果当时", "许嵩", "自定义", 264, "109951172899966259"),
        t("雨爱", "杨丞琳", "Rainie & Love", 258, "109951172020385959"),
        t("七里香", "周杰伦", "七里香", 299),
        t("青花瓷", "周杰伦", "我很忙", 239),
        t("夜曲", "周杰伦", "十一月的萧邦", 226),
        t("告白气球", "周杰伦", "周杰伦的床边故事", 215),
        t("搁浅", "周杰伦", "七里香", 240),
        t("简单爱", "周杰伦", "范特西", 270),
        t("十年", "陈奕迅", "黑白灰", 205),
        t("浮夸", "陈奕迅", "U87", 284),
        t("爱情转移", "陈奕迅", "认了吧", 260),
        t("K歌之王", "陈奕迅", "打得火热", 221),
        t("江南", "林俊杰", "第二天堂", 268),
        t("可惜没如果", "林俊杰", "新地球", 298),
        t("修炼爱情", "林俊杰", "因你而在", 287),
        t("倔强", "五月天", "神的孩子都在跳舞", 261),
        t("知足", "五月天", "知足", 256),
        t("温柔", "五月天", "爱情万岁", 269),
        t("泡沫", "G.E.M. 邓紫棋", "Xposed", 258),
        t("传奇", "王菲", "传奇", 298),
        t("丑八怪", "薛之谦", "意外", 253),
        t("像我这样的人", "毛不易", "平凡的一天", 207),
        t("素颜", "许嵩", "素颜", 238),
        t("年少有为", "李荣浩", "耳朵", 279),
        t("大鱼", "周深", "大鱼海棠", 313),
        t("小幸运", "田馥甄", "我的少女时代", 265),
        t("遇见", "孙燕姿", "The Moment", 210),
        t("勇气", "梁静茹", "勇气", 241),
        t("光辉岁月", "Beyond", "命运派对", 301),
        t("红日", "李克勤", "红日", 287),
        t("风继续吹", "张国荣", "风继续吹", 312),
        t("爱人错过", "告五人", "我肯定在几百年前就说过爱你", 292),
        t("说谎", "林宥嘉", "感官/世界", 271),
        t("永不失联的爱", "周兴哲", "如果雨之后", 259),
        t("Summer", "久石让", "菊次郎的夏天", 146),
        t("天空之城", "久石让", "天空之城", 242),
        t("Lemon", "米津玄师", "STRAY SHEEP", 255),
        // AI 音乐
        online("2757141520", "若一去不回", "Innokids英之子乐队", "若一去不回", 245, "https://p1.music.126.net/PbLv6A6hu3SeFOtozmzw3w==/109951172174107006.jpg"),
        online("3313010501", "美猴亡", "漫游会议室", "美猴亡", 178, "https://p1.music.126.net/VmvtiU7dsf_UDIWPrGkQLQ==/109951172219820390.jpg"),
        online("3324117652", "菩萨鱼", "漫游会议室", "菩萨鱼", 225, "https://p2.music.126.net/TFkV817EtWxVbFDa38gzOg==/109951172512071318.jpg"),
        online("3362244779", "喜欢到不喜欢为止", "kda kk", "喜欢到不喜欢为止", 211, "https://p1.music.126.net/b3a5WeLrx2NFswRbLjRUUQ==/109951172931915148.jpg"),
        online("3377138219", "乐鸣东方", "洛天依", "乐鸣东方", 243, "https://p1.music.126.net/dfwZ624068i-IvFSAmvuSg==/109951173154927542.jpg"),
        online("3358345179", "为蓝", "Yuri尤栗", "为蓝", 175, "https://p1.music.126.net/a-RE8C9SHV2TeI51uqj_Uw==/109951172872614445.jpg"),
        online("3374253300", "不跪的花", "央金拉姆.阿依", "不跪的花", 153, "https://p2.music.126.net/ZhGgVd4aIq5SLDUfEu7RfA==/109951173114375461.jpg"),
        online("3389343998", "这一次", "许白Xub", "下雨的声音", 243, "https://p1.music.126.net/vKNp2L_msxqv8MnSrEf3bg==/109951173098929646.jpg"),
        online("3384834496", "指纹", "双面胶", "指纹", 248, "https://p2.music.126.net/LWywd1FB6KWvjxjQ0USYeg==/109951173260122431.jpg"),
        online("2750240190", "我是人间惆怅客", "空想之喵", "我是人间惆怅客", 208, "https://p2.music.126.net/sPMEbWpOg3h9JeLBmRjPLA==/109951172070541360.jpg"),
        // 扩充曲库：华语流行 / 港乐 / 摇滚 / 民谣 / 国风
        t("认真的雪", "薛之谦", "未完成", 224),
        t("模特", "李荣浩", "模特", 300),
        t("李白", "李荣浩", "模特", 273),
        t("魔鬼中的天使", "田馥甄", "渺小", 262),
        t("喜欢你", "G.E.M. 邓紫棋", "新的心跳", 251),
        t("体面", "于文文", "体面", 255),
        t("说散就散", "袁娅维", "说散就散", 234),
        t("成全", "刘若英", "我等你", 300),
        t("很爱很爱你", "刘若英", "很爱很爱你", 260),
        t("宁夏", "梁静茹", "燕尾蝶", 235),
        t("会呼吸的痛", "梁静茹", "亲亲", 270),
        t("天黑黑", "孙燕姿", "孙燕姿", 300),
        t("开始懂了", "孙燕姿", "我要的幸福", 250),
        t("一千年以后", "林俊杰", "编号89757", 250),
        t("她说", "林俊杰", "她说", 300),
        t("小酒窝", "林俊杰", "JJ陆", 230),
        t("背对背拥抱", "林俊杰", "100天", 250),
        t("红玫瑰", "陈奕迅", "What's Going On...?", 260),
        t("淘汰", "陈奕迅", "认了吧", 260),
        t("单车", "陈奕迅", "Shall We Dance? Shall We Talk!", 240),
        t("恋爱ing", "五月天", "知足", 220),
        t("离开地球表面", "五月天", "离开地球表面", 230),
        t("挪威的森林", "伍佰 & China Blue", "爱情的尽头", 350),
        t("突然的自我", "伍佰 & China Blue", "忘情水", 220),
        t("浪人情歌", "伍佰 & China Blue", "浪人情歌", 250),
        t("真的爱你", "Beyond", "秘密警察", 260),
        t("不再犹豫", "Beyond", "犹豫", 260),
        t("月半小夜曲", "李克勤", "命运符号", 260),
        t("护花使者", "李克勤", "破晓时份", 230),
        t("当年情", "张国荣", "英雄本色", 250),
        t("倩女幽魂", "张国荣", "倩女幽魂", 230),
        t("沉默是金", "张国荣", "Hot Summer", 250),
        t("千千阙歌", "陈慧娴", "永远是你的朋友", 300),
        t("飘雪", "陈慧娴", "归来吧", 240),
        t("容易受伤的女人", "王菲", "执迷不悔", 250),
        t("如愿", "王菲", "如愿", 250),
        t("因为爱情", "陈奕迅 / 王菲", "因为爱情", 210),
        t("普通朋友", "陶喆", "I'm OK", 250),
        t("爱很简单", "陶喆", "David Tao", 250),
        t("小镇姑娘", "陶喆", "I'm OK", 280),
        t("唯一", "王力宏", "唯一", 240),
        t("大城小爱", "王力宏", "盖世英雄", 230),
        t("那些年", "胡夏", "那些年", 230),
        t("同桌的你", "老狼", "恋恋风尘", 250),
        t("睡在我上铺的兄弟", "老狼", "校园民谣", 260),
        t("白衣飘飘的年代", "叶蓓", "纯真年代", 250),
        t("蓝莲花", "许巍", "时光·漫步", 250),
        t("曾经的你", "许巍", "每一刻都是崭新的", 260),
        t("旅行", "许巍", "每一刻都是崭新的", 240),
        t("故乡", "许巍", "那一年", 280),
        t("春天里", "汪峰", "信仰在空中飘扬", 300),
        t("怒放的生命", "汪峰", "怒放的生命", 270),
        t("北京北京", "汪峰", "勇敢的心", 300),
        t("存在", "汪峰", "生无所求", 280),
        t("董小姐", "宋冬野", "安和桥北", 300),
        t("安和桥", "宋冬野", "安和桥北", 280),
        t("斑马，斑马", "宋冬野", "安和桥北", 260),
        t("南山南", "马頔", "孤岛", 280),
        t("理想三旬", "陈鸿宇", "浓烟下的诗歌电台", 230),
        t("儿时", "刘昊霖", "儿时", 240),
        t("可能", "程响", "可能", 230),
        t("人间烟火", "程响", "人间烟火", 220),
        t("一路生花", "温奕心", "一路生花", 230),
        t("星辰大海", "黄霄雲", "星辰大海", 230),
        t("你的答案", "阿冗", "你的答案", 230),
        t("少年", "梦然", "少年", 230),
        t("万疆", "李玉刚", "万疆", 230),
        t("赤伶", "李玉刚", "赤伶", 250),
        t("新贵妃醉酒", "李玉刚", "新贵妃醉酒", 280),
        t("刚好遇见你", "李玉刚", "刚好遇见你", 230),
        t("芒种", "音阙诗听", "芒种", 230),
        t("红昭愿", "音阙诗听", "红昭愿", 230),
        t("琵琶行", "奇然 / 沈谧仁", "琵琶行", 300),
        t("清明上河图", "李玉刚", "莲花", 280),
        t("下山", "要不要买菜", "下山", 210),
        t("踏山河", "是七叔呢", "踏山河", 210),
        t("半生雪", "是七叔呢", "半生雪", 220),
        t("大风吹", "王赫野", "大风吹", 210),
        t("白月光与朱砂痣", "大籽", "白月光与朱砂痣", 230),
        t("不过人间", "海来阿木", "不过人间", 230),
        t("点歌的人", "海来阿木", "点歌的人", 230),
        t("西楼儿女", "海来阿木", "西楼儿女", 230),
        t("童话", "光良", "童话", 245),
        t("离歌", "信乐团", "天高地厚", 280),
        t("死了都要爱", "信乐团", "信乐团", 270)
    ).plus(EXTRA_SONGS.flatMap { (artist, songs) -> songs.map { (name, album) -> t(name, artist, album, 240) } })
        .distinctBy { "${it.name}__${it.artist}" }

    private fun pick(vararg names: String): List<Track> =
        names.mapNotNull { n -> TRACKS.find { it.name == n } }

    /** AI 分类只认这批明确的 AI 曲目，不能再拿“有网易云 id”当判据。 */
    private val AI_TRACK_NAMES = setOf(
        "若一去不回", "美猴亡", "菩萨鱼", "喜欢到不喜欢为止", "乐鸣东方",
        "为蓝", "不跪的花", "这一次", "指纹", "我是人间惆怅客"
    )
    val AI_TRACKS: List<Track> = TRACKS.filter { it.name in AI_TRACK_NAMES }

    /** 十张“网易云”风格歌单，曲目全部来自站内已有曲库，播放时再按歌名解析音源。 */
    private val NETEASE_PLAYLISTS: List<MusicPlaylist> = listOf(
        MusicPlaylist("netease-love", "网易云热评 · 爱而不得",
            "那些评论区里反复出现的名字，和没说出口的再见。", "32.7万", listOf("网易云", "热评", "遗憾"),
            pick("后来", "匆匆那年", "可惜没如果", "修炼爱情", "十年", "爱情转移", "富士山下", "好久不见",
                "演员", "丑八怪", "认真的雪", "你还要我怎样", "刚刚好", "一半", "天份", "木偶人",
                "慢半拍", "这么久没见", "无数", "可", "情书", "安静", "搁浅", "轨迹", "断了的弦",
                "借口", "最长的电影", "说好的幸福呢", "蒲公英的约定", "彩虹")),
        MusicPlaylist("netease-emo", "网易云 · 深夜emo",
            "凌晨一点以后才敢点开的歌单。", "28.4万", listOf("网易云", "深夜", "emo"),
            pick("海底", "晚安", "消愁", "像我这样的人", "漠河舞厅", "云烟成雨", "一生所爱", "大鱼",
                "红豆", "后来", "好久不见", "如果当时", "雨爱", "画心", "慢慢喜欢你", "安和桥",
                "董小姐", "斑马，斑马", "南山南", "理想三旬", "儿时", "这世界那么多人")),
        MusicPlaylist("netease-commute", "网易云 · 通勤耳机",
            "地铁进站前的最后一口咖啡，和陪你撑过早高峰的鼓点。", "24.1万", listOf("网易云", "通勤", "提神"),
            pick("海阔天空", "夜空中最亮的星", "平凡之路", "孤勇者", "稻香", "突然好想你", "倔强", "红日",
                "离开地球表面", "恋爱ing", "怒放的生命", "蓝莲花", "曾经的你", "旅行", "一路生花",
                "星辰大海", "少年", "你的答案", "大风吹", "起风了", "光年之外", "江南", "修炼爱情")),
        MusicPlaylist("netease-canto", "网易云 · 港乐情书",
            "从红馆到旺角，写给港乐的一封长信。", "41.2万", listOf("网易云", "粤语", "港乐"),
            pick("海阔天空", "光辉岁月", "真的爱你", "不再犹豫", "喜欢你", "冷雨夜", "情人", "灰色轨迹",
                "谁伴我闯荡", "岁月无声", "旧日的足迹", "无尽空虚", "抗战二十年", "农民", "俾面派对",
                "午夜怨曲", "逝去日子", "孤单一吻", "现代舞台", "秘密警察", "冲开一切", "原谅我今天",
                "与你共行", "最后的对话", "千金一刻", "玻璃箱", "随意飘荡", "富士山下", "浮夸", "K歌之王",
                "单车", "明年今日", "打回原形", "防不胜防", "十面埋伏", "人来人往", "与我常在",
                "天下无双", "幸福摩天轮", "苦瓜", "任我行", "无条件", "是但求其爱", "千千阙歌",
                "月半小夜曲", "护花使者", "当年情", "倩女幽魂", "沉默是金", "风继续吹", "红日",
                "一生所爱", "偏偏喜欢你", "男儿当自强", "沧海一声笑")),
        MusicPlaylist("netease-guofeng", "网易云 · 国风画卷",
            "一开口就是山河与旧梦。", "19.8万", listOf("网易云", "国风", "戏腔"),
            pick("万疆", "赤伶", "新贵妃醉酒", "刚好遇见你", "芒种", "红昭愿", "琵琶行", "清明上河图",
                "下山", "踏山河", "半生雪", "白月光与朱砂痣", "青花瓷", "东风破", "发如雪", "千里之外",
                "菊花台", "兰亭序", "烟花易冷", "本草纲目", "双截棍", "沧海一声笑", "男儿当自强",
                "大鱼", "不染", "无问", "凉凉", "只要平凡")),
        MusicPlaylist("netease-female", "网易云 · 大女主",
            "温柔是底色，锋利是选择。", "36.5万", listOf("网易云", "女声", "力量"),
            pick("泡沫", "光年之外", "喜欢你", "体面", "说散就散", "魔鬼中的天使", "小幸运", "如愿",
                "遇见", "开始懂了", "宁夏", "会呼吸的痛", "勇气", "千千阙歌", "飘雪", "容易受伤的女人",
                "女人花", "亲密爱人", "潇洒走一回", "至少还有你", "伤痕", "为你我受冷风吹", "夜太黑",
                "听说爱情回来过", "铿锵玫瑰", "后来", "很爱很爱你", "成全", "梦醒时分")),
        MusicPlaylist("netease-rain", "网易云 · 雨天心事",
            "雨声落下的时候，心事就有了形状。", "16.9万", listOf("网易云", "雨天", "治愈"),
            pick("雨爱", "云烟成雨", "听见下雨的声音", "心雨", "雨下一整晚", "冰雨", "烟雨凄迷",
                "红豆", "后来", "好久不见", "如果当时", "画心", "慢慢喜欢你", "安和桥", "董小姐",
                "斑马，斑马", "南山南", "理想三旬", "儿时", "这世界那么多人")),
        MusicPlaylist("netease-city", "网易云 · 城市漫游",
            "把城市当唱片，走到哪一首就听哪一首。", "22.6万", listOf("网易云", "城市", "公路"),
            pick("成都", "北京北京", "上海一九四三", "鼓楼", "南方姑娘", "小镇姑娘", "老街", "安和桥",
                "理想三旬", "故乡", "旅行", "曾经的你", "蓝莲花", "平凡之路", "夜空中最亮的星",
                "一路生花")),
        MusicPlaylist("netease-run", "网易云 · 跑步电波",
            "步频 180，耳机里要有风。", "30.3万", listOf("网易云", "跑步", "燃"),
            pick("离开地球表面", "恋爱ing", "倔强", "怒放的生命", "海阔天空", "红日", "不再犹豫",
                "大风吹", "少年", "你的答案", "一路生花", "星辰大海", "夜空中最亮的星", "平凡之路",
                "蓝莲花", "曾经的你", "旅行", "春天里", "存在", "突然的自我", "挪威的森林",
                "死了都要爱", "离歌")),
        MusicPlaylist("netease-golden", "网易云 · 华语黄金年代",
            "磁带、CD 和第一次心动，都在这张歌单里。", "45.8万", listOf("网易云", "华语", "经典"),
            pick("吻别", "一千个伤心的理由", "慢慢", "一路上有你", "祝福", "饿狼传说", "我等到花儿也谢了",
                "忘记你我做不到", "想和你去吹吹风", "回头太难", "情书", "她来听我的演唱会", "如果这都不算爱",
                "心如刀割", "李香兰", "每天爱你多一些", "遥远的她", "月半弯", "太阳星辰",
                "还是觉得你最好", "只想一生跟你走", "旧情绵绵", "离开以后", "爱是永恒", "头发乱了",
                "咖啡", "用余生去爱", "我醒着做梦", "时间有泪"))
    )

    val PLAYLISTS: List<MusicPlaylist> = listOf(
        MusicPlaylist("midnight-loop", "深夜循环", "深夜专属的温柔氛围音与慢拍旋律，陪伴每一个失眠夜。", "12.4万", listOf("夜晚", "治愈", "慢歌"),
            pick("海底", "晚安", "红豆", "后来", "消愁", "漠河舞厅", "云烟成雨", "一生所爱", "大鱼", "像我这样的人", "好久不见", "搁浅", "可惜没如果", "说谎")),
        MusicPlaylist("ambient-lab", "氛围实验室", "空旷混响与轻盈律动，写稿、阅读、放空时最合适的背景。", "2.8万", listOf("氛围", "专注", "纯享"),
            pick("云烟成雨", "雨爱", "慢慢喜欢你", "如果当时", "漠河舞厅", "画心", "Summer", "天空之城", "Lemon")),
        MusicPlaylist("ost-collection", "收藏的影视原声", "那些让你在片尾字幕亮起时舍不得退出播放器的旋律。", "5.6万", listOf("影视原声", "回忆"),
            pick("一生所爱", "画心", "匆匆那年", "孤勇者", "光年之外", "雨爱", "大鱼", "小幸运")),
        MusicPlaylist("commute-charge", "通勤充电", "地铁与早高峰的节奏补给，从第一站就有精神。", "8.1万", listOf("通勤", "元气"),
            pick("海阔天空", "夜空中最亮的星", "平凡之路", "孤勇者", "稻香", "突然好想你", "倔强", "红日")),
        MusicPlaylist("mandarin-picks", "华语精选", "华语流行里最耐听的那一档，循环十遍也不会腻。", "9.7万", listOf("华语", "流行"),
            pick("起风了", "晴天", "富士山下", "演员", "慢慢喜欢你", "稻香", "后来", "七里香", "青花瓷", "江南", "修炼爱情", "遇见", "勇气", "十年", "爱情转移", "年少有为", "丑八怪", "永不失联的爱")),
        MusicPlaylist("indie-folk", "独立民谣", "木吉他与故事感，适合一个人走很长的路。", "3.2万", listOf("民谣", "独立"),
            pick("成都", "平凡之路", "漠河舞厅", "云烟成雨", "消愁", "爱人错过")),
        MusicPlaylist("cantopop-classics", "粤语经典留声", "港乐黄金年代的深情与热血，每一首都是时代的回响。", "7.4万", listOf("粤语", "经典"),
            pick("海阔天空", "光辉岁月", "富士山下", "浮夸", "K歌之王", "一生所爱", "红日", "风继续吹")),
        MusicPlaylist("ai-hits", "AI 热歌 · 2026", "网易云等平台年度 AI 歌曲精选：从《若一去不回》到《美猴亡》。", "18.6万", listOf("AI 音乐", "年度精选"),
            AI_TRACKS),
        MusicPlaylist("rock-anthems", "摇滚不死", "从地下到体育馆，先把音量拧到最大再按播放。", "6.9万", listOf("摇滚", "热血"),
            pick("海阔天空", "光辉岁月", "真的爱你", "不再犹豫", "蓝莲花", "曾经的你", "春天里", "怒放的生命", "北京北京", "存在", "突然的自我", "挪威的森林")),
        MusicPlaylist("female-healing", "女声治愈", "温柔又有力量的女声，适合下班路上把情绪慢慢放平。", "11.2万", listOf("女声", "治愈"),
            pick("如愿", "遇见", "开始懂了", "宁夏", "会呼吸的痛", "勇气", "小幸运", "魔鬼中的天使", "泡沫", "喜欢你", "体面", "说散就散", "千千阙歌")),
        MusicPlaylist("male-voice", "男声低音", "低音一开口，整个房间都安静下来。", "8.8万", listOf("男声", "低音"),
            pick("十年", "好久不见", "红玫瑰", "淘汰", "单车", "富士山下", "爱情转移", "浮夸", "演员", "认真的雪", "模特", "李白", "南山南")),
        MusicPlaylist("cantopop-gold", "港乐黄金年代", "从红馆到卡带，港乐最会讲故事的那些年。", "9.5万", listOf("粤语", "港乐"),
            pick("千千阙歌", "月半小夜曲", "护花使者", "当年情", "倩女幽魂", "沉默是金", "容易受伤的女人", "喜欢你", "风继续吹", "红日", "海阔天空", "光辉岁月", "真的爱你")),
        MusicPlaylist("guofeng-new", "国风新声", "戏腔、琵琶与电子节拍，古意也可以很新。", "7.6万", listOf("国风", "戏腔"),
            pick("万疆", "赤伶", "新贵妃醉酒", "刚好遇见你", "芒种", "红昭愿", "琵琶行", "清明上河图", "下山", "踏山河", "半生雪", "白月光与朱砂痣")),
        MusicPlaylist("campus-folk", "校园民谣", "木吉他、旧操场和没说完的再见。", "4.3万", listOf("民谣", "校园"),
            pick("同桌的你", "睡在我上铺的兄弟", "白衣飘飘的年代", "成都", "南山南", "董小姐", "安和桥", "斑马，斑马", "理想三旬", "儿时", "平凡之路", "云烟成雨")),
        MusicPlaylist("workout-run", "运动燃脂", "步频 180，跟着鼓点再撑最后一公里。", "13.7万", listOf("运动", "燃"),
            pick("离开地球表面", "恋爱ing", "倔强", "怒放的生命", "海阔天空", "红日", "不再犹豫", "大风吹", "少年", "你的答案", "一路生花", "星辰大海")),
        MusicPlaylist("sleep-lofi", "睡前轻音乐", "把灯关掉，音量调到刚好能听见。", "5.8万", listOf("助眠", "轻音乐"),
            pick("Summer", "天空之城", "大鱼", "云烟成雨", "晚安", "慢慢喜欢你", "雨爱", "如果当时", "红豆", "后来", "安和桥", "儿时")),
        MusicPlaylist("road-trip", "自驾公路", "窗外是旷野，副驾是喜欢的人。", "6.4万", listOf("公路", "旅行"),
            pick("平凡之路", "旅行", "曾经的你", "蓝莲花", "故乡", "成都", "海阔天空", "红日", "一路生花", "星辰大海", "夜空中最亮的星", "存在")),
        MusicPlaylist("ktv-hits", "KTV 必点", "前奏一响，全场都会替你唱副歌。", "15.3万", listOf("KTV", "合唱"),
            pick("晴天", "后来", "十年", "勇气", "遇见", "突然好想你", "童话", "离歌", "死了都要爱", "江南", "修炼爱情", "演员", "小酒窝", "因为爱情"))
    ) + NETEASE_PLAYLISTS

    val HOME_TILES = listOf(
        HomeTile("new", "热门新歌", "本周上新", "commute-charge"),
        HomeTile("daily", "今日推荐", "为你挑选", "midnight-loop"),
        HomeTile("mandarin", "华语精选", "经典耐听", "mandarin-picks")
    )

    val RANK_BOARDS = listOf(
        RankBoard("hot", "热歌榜", "每日更新", "rank-hot", listOf("起风了", "孤勇者", "晴天", "稻香", "七里香", "富士山下", "十年", "演员", "消愁", "海阔天空")),
        RankBoard("new", "新歌榜", "本周上新", "rank-new", listOf("漠河舞厅", "云烟成雨", "雨爱", "爱人错过", "Lemon", "永不失联的爱", "大鱼", "小幸运")),
        RankBoard("rising", "飙升榜", "热度飙升", "rank-rising", listOf("海底", "晚安", "如果当时", "浮夸", "K歌之王", "红日", "风继续吹", "光辉岁月")),
        RankBoard("ai", "AI 热播榜", "AI 生成实时热度", "rank-ai", AI_TRACKS.map { it.name }),
        RankBoard("mandarin", "华语榜", "华语流行风向", "rank-mandarin", listOf("晴天", "江南", "后来", "修炼爱情", "年少有为", "演员", "如愿", "成都")),
        RankBoard("cantonese", "粤语榜", "港乐经典与新声", "rank-cantonese", listOf("海阔天空", "富士山下", "千千阙歌", "红日", "月半小夜曲", "偏偏喜欢你", "男儿当自强", "风继续吹")),
        RankBoard("folk", "民谣榜", "木吉他与故事", "rank-folk", listOf("成都", "南山南", "董小姐", "理想三旬", "安和桥", "斑马，斑马", "同桌的你", "平凡之路")),
        RankBoard("rock", "摇滚榜", "把音量拧到最大", "rank-rock", listOf("蓝莲花", "春天里", "怒放的生命", "光辉岁月", "真的爱你", "突然的自我", "挪威的森林", "无地自容")),
        RankBoard("ost", "影视原声榜", "片尾字幕响起时", "rank-ost", listOf("一生所爱", "画心", "匆匆那年", "孤勇者", "光年之外", "大鱼", "凉凉", "只要平凡")),
        RankBoard("night", "深夜治愈榜", "关灯后的单曲循环", "rank-night", listOf("海底", "晚安", "红豆", "后来", "消愁", "漠河舞厅", "这世界那么多人", "好久不见")),
        RankBoard("workout", "运动燃脂榜", "步频 180 的鼓点", "rank-workout", listOf("离开地球表面", "恋爱ing", "倔强", "逆战", "红日", "不再犹豫", "大风吹", "少年")),
        RankBoard("retro", "怀旧金曲榜", "前奏一响就是青春", "rank-retro", listOf("吻别", "忘情水", "水手", "星星点灯", "心太软", "伤心太平洋", "大约在冬季", "一场游戏一场梦"))
    )

    private fun rankTracks(seedNames: List<String>, offset: Int): List<Track> {
        val seed = seedNames.mapNotNull { n -> TRACKS.find { it.name == n } }
        val seedKeys = seed.map { it.favoriteKey() }.toHashSet()
        val rest = TRACKS.asSequence()
            .filter { seedKeys.add(it.favoriteKey()) }
            .sortedBy { ((it.name.hashCode() * 31 + offset * 7919) and 0x7fffffff) }
            .toList()
        return (seed + rest).take(100)
    }

    val RANK_PLAYLISTS: List<MusicPlaylist> = RANK_BOARDS.mapIndexed { idx, b ->
        // AI 榜只能放 AI 曲目，不能再用全曲库补足到 100 首。
        val tracks = if (b.id == "ai") AI_TRACKS else rankTracks(b.trackNames, idx)
        MusicPlaylist(
            id = b.playlistId,
            name = b.name,
            desc = "${b.hint} · 收录 ${tracks.size} 首热门曲目",
            plays = when (idx) { 0 -> "38.6万"; 1 -> "21.4万"; 2 -> "29.8万"; else -> "18.6万" },
            tags = listOf("排行榜", b.name),
            tracks = tracks
        )
    }

    val MUSIC_CATEGORIES = listOf(
        MusicCategory("night", "深夜", listOf("midnight-loop", "ambient-lab", "sleep-lofi", "netease-emo", "netease-rain")),
        MusicCategory("commute", "通勤", listOf("commute-charge", "road-trip", "netease-commute")),
        MusicCategory("ost", "影视原声", listOf("ost-collection")),
        MusicCategory("mandarin", "华语", listOf("mandarin-picks", "male-voice", "ktv-hits", "netease-love", "netease-female", "netease-rain", "netease-golden", "netease-commute")),
        MusicCategory("cantonese", "粤语", listOf("cantopop-classics", "cantopop-gold", "netease-canto")),
        MusicCategory("folk", "民谣", listOf("indie-folk", "campus-folk")),
        MusicCategory("rock", "摇滚", listOf("rock-anthems")),
        MusicCategory("female", "女声", listOf("female-healing", "netease-female")),
        MusicCategory("guofeng", "国风", listOf("guofeng-new", "netease-guofeng")),
        MusicCategory("workout", "运动", listOf("workout-run", "netease-run", "netease-commute")),
        MusicCategory("road", "公路", listOf("road-trip", "netease-city", "netease-commute")),
        MusicCategory("netease", "网易云", listOf(
            "netease-love", "netease-emo", "netease-commute", "netease-canto", "netease-guofeng",
            "netease-female", "netease-rain", "netease-city", "netease-run", "netease-golden"
        )),
        MusicCategory("ai", "AI 音乐", listOf("ai-hits"))
    )

    val ARTISTS: List<ArtistInfo> by lazy {
        TRACKS.groupBy { it.artist }.map { (name, list) -> ArtistInfo(name, list) }
    }

    val ALBUMS: List<AlbumInfo> by lazy {
        TRACKS.filter { it.album.isNotBlank() }
            .groupBy { it.album }
            .filter { it.value.isNotEmpty() }
            .map { (album, list) -> AlbumInfo("album-$album", album, list.first().artist, list) }
            .sortedByDescending { it.tracks.size }
    }

    val RECOMMEND_POOL: List<Track> by lazy {
        (PLAYLISTS[0].tracks + PLAYLISTS[1].tracks).distinctBy { it.name }
    }

    /** 每个分类的“全部歌曲”只聚合该分类下的歌单，不再拿全曲库随机补足，避免 AI/粤语等分类串歌。 */
    val CATEGORY_ALL_PLAYLISTS: List<MusicPlaylist> by lazy {
        MUSIC_CATEGORIES.map { cat ->
            val all = cat.playlistIds.mapNotNull { playlistById(it) }
                .flatMap { it.tracks }
                .distinctBy { it.favoriteKey() }
                .take(300)
            MusicPlaylist(
                id = "cat-all-${cat.id}",
                name = "${cat.name}全部",
                desc = "收录 ${cat.name} 分类下 ${all.size} 首歌曲。",
                plays = "12.8万",
                tags = listOf(cat.name, "全部"),
                tracks = all
            )
        }
    }

    /** 歌手页：点开就是该歌手的全部曲目，不再只播一两首。 */
    val ARTIST_PLAYLISTS: Map<String, MusicPlaylist> by lazy {
        ARTISTS.associate { artist ->
            val tracks = artist.tracks.sortedWith(compareBy({ it.album }, { it.name }))
            val albumCount = tracks.map { it.album }.filter { it.isNotBlank() }.distinct().size
            "artist-${artist.name}" to MusicPlaylist(
                id = "artist-${artist.name}",
                name = artist.name,
                desc = "歌手 · 共 ${tracks.size} 首歌曲 / ${albumCount} 张专辑",
                plays = "${tracks.size} 首",
                tags = listOf("歌手", artist.name),
                tracks = tracks
            )
        }
    }

    /** 专辑页数据：按专辑聚合，单张专辑至少 2 首。 */
    val ALBUM_PLAYLISTS: Map<String, MusicPlaylist> by lazy {
        ALBUMS.associate { album ->
            "album-${album.key}" to MusicPlaylist(
                id = "album-${album.key}",
                name = album.name,
                desc = "${album.artist} · ${album.tracks.size} 首",
                plays = "${album.tracks.size} 首",
                tags = listOf("专辑", album.artist),
                tracks = album.tracks
            )
        }
    }

    fun categoryAllPlaylist(categoryId: String): MusicPlaylist? =
        CATEGORY_ALL_PLAYLISTS.find { it.id == "cat-all-$categoryId" }

    fun playlistById(id: String): MusicPlaylist? {
        return PLAYLISTS.find { it.id == id }
            ?: RANK_PLAYLISTS.find { it.id == id }
            ?: CATEGORY_ALL_PLAYLISTS.find { it.id == id }
            ?: ARTIST_PLAYLISTS[id]
            ?: ALBUM_PLAYLISTS[id]
    }

    /** 歌单封面：优先用户手动设置，其次真实 http 封面，最后才用 /api/cover 二次解析地址。 */
    fun playlistCoverUrl(playlist: UserPlaylist): String? {
        playlist.coverUri?.takeIf { it.isNotBlank() }?.let { return it }
        playlist.tracks.firstOrNull { !it.cover.isNullOrBlank() }?.cover
            ?.takeIf { it.startsWith("http") }
            ?.let { return it }
        playlist.coverTrackUrl?.takeIf { it.isNotBlank() }?.let { return it }
        return playlist.tracks.firstNotNullOfOrNull { trackCoverUrl(it) }
    }

    fun trackCoverUrl(track: Track): String? {
        if (!track.cover.isNullOrBlank()) return track.cover
        val enc = { v: String -> java.net.URLEncoder.encode(v, "UTF-8") }
        if (track.picId.isNotBlank()) {
            val src = track.source.ifBlank { "netease" }
            return "/api/cover?id=${enc(track.picId)}&source=${enc(src)}"
        }
        if (track.id.isNotBlank() && track.id.all { it.isDigit() }) {
            return "/api/cover?sid=${track.id}"
        }
        if (track.name.isNotBlank()) {
            val sb = StringBuilder("/api/cover?name=${enc(track.name)}")
            if (track.artist.isNotBlank()) {
                sb.append("&artist=${enc(track.artist)}")
            }
            return sb.toString()
        }
        return null
    }
}
