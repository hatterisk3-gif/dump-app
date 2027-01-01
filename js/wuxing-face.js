(function () {
  'use strict';

  const HISTORY_KEY = 'dump_wuxing_face_history_v1';
  const HISTORY_META_KEY = 'dump_wuxing_face_history_meta_v1';
  const AUTO_SAVE_PHOTO_KEY = 'dump_wuxing_face_save_photo_v1';
  const HISTORY_LIMIT = 50;
  const DELETED_IDS_LIMIT = 200;
  const LOCAL_PHOTO_CACHE_LIMIT = 5;
  const PHOTO_RETRY_COOLDOWN_MS = 30000;
  const WXF_CLOUD_FOLDER = '__SYSTEM__';
  const WXF_CLOUD_FILE = 'wuxing_face_history';
  const MAX_IMAGE_SIDE = 768;
  const JPEG_QUALITY = 0.85;
  const DEFAULT_WORKER_URL = 'https://dump-media.hatterisk3.workers.dev';

  // 時計回り・相生順（上: 木 → 右上: 火 → 右下: 土 → 左下: 金 → 左上: 水）
  const ELEMENT_ORDER = ['wood', 'fire', 'earth', 'metal', 'water'];

  const ELEMENT_META = {
    wood: {
      key: 'wood',
      kanji: '木',
      label: '木（もく）',
      emoji: '🌿',
      colorDark: '#34d399',
      colorLight: '#059669',
      softDark: 'rgba(16, 185, 129, 0.16)',
      softLight: 'rgba(5, 150, 105, 0.10)',
      borderDark: 'rgba(52, 211, 153, 0.38)',
      borderLight: 'rgba(5, 150, 105, 0.28)',
      mode: '前進・集中・自立モード',
      signs: '眉間にシワ、目力が強い、口元をギュッと結ぶ',
      excess: '張り詰め・イライラ・譲れない状態になりやすい',
      balanceTarget: 'fire',
      balanceBadge: '火を足す',
      resetTitle: '口角をふっと2mm上げて目尻を緩める',
      resetTip: '眉間の力を抜き、息を長く吐きながら口角を少し上げてみてください。前進の張り詰めがフッとほぐれます。',
      balancedTip: '良い集中と前進の気が出ています。ときどき眉間と奥歯を緩めて、しなやかなペースを保ちましょう。',
      cautions: [
        '気合や集中が張り詰めすぎて、イライラや焦りが出やすい',
        '自分のペースを譲れず、完璧主義で眉間・肩に力が入りやすい',
        '予定を詰め込みすぎて、気づかないうちに消耗しやすい'
      ],
      balanceActions: [
        '予定やタスクに意識して余白を作り、「まあいいか」と緩める時間を入れる',
        '肩・奥歯・眉間の力を抜き、息を長く吐いて緊張をほどく',
        '火（楽しさ・笑顔）や土（落ち着き）の要素を足して、しなやかさを取り戻す'
      ],
      excessAlert: '張り詰め・力みのサインが強めです。まずは判断や作業を一度止め、深呼吸で肩と眉間を緩めるのが最優先です。',
      boostWhenLow: '前進・スタートの勢いが控えめ。小さな一歩を1つ決めて動き出す・背筋を伸ばすと巡りが上がります。'
    },
    fire: {
      key: 'fire',
      kanji: '火',
      label: '火（か）',
      emoji: '🔥',
      colorDark: '#fb7185',
      colorLight: '#e11d48',
      softDark: 'rgba(244, 63, 94, 0.16)',
      softLight: 'rgba(225, 29, 72, 0.09)',
      borderDark: 'rgba(251, 113, 133, 0.38)',
      borderLight: 'rgba(225, 29, 72, 0.28)',
      mode: '楽しさ・発散・表現モード',
      signs: '自然な笑顔、目尻が下がる、表情の動きが豊か',
      excess: '空回り・無理な愛想笑いになりやすい',
      balanceTarget: 'earth',
      balanceBadge: '土で落ち着かせる',
      resetTitle: '一度真顔に戻して頬と口元の力をストンと抜く',
      resetTip: '人前に合わせる笑顔をいったん休み、頬の重みを感じながらゆっくり深呼吸して軸を戻しましょう。',
      balancedTip: '自然な明るさと表現の気が巡っています。今の軽やかさをそのまま楽しみながら過ごせそうです。',
      cautions: [
        'テンションや勢いで空回りし、あとからどっと燃え尽きやすい',
        '周囲に合わせる無理な愛想笑いや気遣いで、内側のエネルギーを消耗しやすい',
        '感情の波が大きくなり、勢いのまま即決・言いすぎになりやすい'
      ],
      balanceActions: [
        '返事や判断の前に一拍おき、クールダウンしてから動く',
        '水分補給と十分な睡眠を優先し、昂ぶった熱を落ち着かせる',
        '水（静けさ・冷静さ）や土（どっしりした軸）を意識し、1人で力を抜く時間を作る'
      ],
      excessAlert: '発散過多や無理な笑顔のサインが出ています。人前のテンションをいったん落とし、静かに休む時間を優先してください。',
      boostWhenLow: '明るさ・発散が控えめ。軽く口角を上げる・好きな音楽や会話で少し気分を外に出すと巡りが良くなります。'
    },
    earth: {
      key: 'earth',
      kanji: '土',
      label: '土（ど）',
      emoji: '⛰️',
      colorDark: '#fbbf24',
      colorLight: '#d97706',
      softDark: 'rgba(245, 158, 11, 0.16)',
      softLight: 'rgba(217, 119, 6, 0.10)',
      borderDark: 'rgba(251, 191, 36, 0.38)',
      borderLight: 'rgba(217, 119, 6, 0.28)',
      mode: '安定・受容・思考モード',
      signs: '穏やかな微笑み、力が抜けた真顔、どっしりした目元',
      excess: '考え込みすぎ・表情が重く動かない状態になりやすい',
      balanceTarget: 'fire',
      balanceBadge: '火を足す',
      resetTitle: 'あえて少し口角を上げて表情筋を動かす',
      resetTip: '重い真顔や考え込みが続いているサイン。目尻を少し緩めて口角を上げるだけで、内側の気の巡りが軽やかに切り替わります。',
      balancedTip: 'どっしりと落ち着いた安定モードです。煮詰まりを感じたら、少し表情を動かすだけで軽さが出ます。',
      cautions: [
        '同じことを頭の中で反芻し、考え込みすぎて動けなくなりやすい',
        '受け止めようとしすぎて気疲れし、表情や体まで重くなりがち',
        '変化を避けて現状維持に固まり、巡りが停滞しやすい'
      ],
      balanceActions: [
        '頭の中のモヤモヤをメモに書き出し、考えるのをいったん外に逃がす',
        '5分の散歩やストレッチなど、軽く体を動かして停滞をほどく',
        '木（新しい刺激・小さな行動）や火（軽やかな笑顔）を足して、流れを軽くする'
      ],
      excessAlert: '思考の重さ・停滞サインが強めです。考え続ける前に、まず体を少し動かすか場所を変えて気分を切り替えましょう。',
      boostWhenLow: '安定・グラウンディングが控えめ。温かい飲み物で一息つく・今やることを1つに絞ると軸が戻ります。'
    },
    metal: {
      key: 'metal',
      kanji: '金',
      label: '金（きん）',
      emoji: '✨',
      colorDark: '#38bdf8',
      colorLight: '#0284c7',
      softDark: 'rgba(56, 189, 248, 0.15)',
      softLight: 'rgba(2, 132, 199, 0.09)',
      borderDark: 'rgba(56, 189, 248, 0.36)',
      borderLight: 'rgba(2, 132, 199, 0.28)',
      mode: '冷静・客観視・割り切りモード',
      signs: 'スッと引き締まった無表情、涼しげ・少し憂いのある目',
      excess: '硬直・ドライすぎ・寂しさに傾きやすい',
      balanceTarget: 'fire',
      balanceBadge: '火の温かさを足す',
      resetTitle: '目尻を緩めて柔らかな微笑みをつくる',
      resetTip: 'クールに引き締まりすぎているときは、頬を少し持ち上げて目元に柔らかさを足すと心の余白が広がります。',
      balancedTip: 'すっきりとした冷静さと客観視が活きています。必要なときに目尻を緩めるとバランスがさらに整います。',
      cautions: [
        '冷静さや正論が強く出すぎて、自分にも相手にも厳しくなりやすい',
        '感情を抑え込みすぎて、表情が硬直したりドライに見られやすい',
        '完璧さや線引きに意識が向き、孤立感・寂しさを抱え込みやすい'
      ],
      balanceActions: [
        '効率や正解から少し離れ、遊び心やちょっとした雑談・笑いを取り入れる',
        '温かい飲み物や入浴で、体と表情のこわばりをほぐす',
        '火（温かみ・感情表現）や水（柔らかさ）を足し、親しみやすさと余白を広げる'
      ],
      excessAlert: '引き締まりすぎ・硬直のサインが強めです。正しさより「ゆるさ・温かさ」を優先して力を抜いてみてください。',
      boostWhenLow: '整理・割り切りが控えめ。不要な予定や迷いを1つ手放し、デスクや頭の中をスッキリさせると整います。'
    },
    water: {
      key: 'water',
      kanji: '水',
      label: '水（すい）',
      emoji: '💧',
      colorDark: '#818cf8',
      colorLight: '#4f46e5',
      softDark: 'rgba(129, 140, 248, 0.16)',
      softLight: 'rgba(79, 70, 229, 0.09)',
      borderDark: 'rgba(129, 140, 248, 0.38)',
      borderLight: 'rgba(79, 70, 229, 0.28)',
      mode: '慎重・内省・知性モード',
      signs: '伏し目がち、静かに観察する目、少しこわばった口元',
      excess: '警戒心・不安・疲労感が出やすい',
      balanceTarget: 'fire',
      balanceBadge: '火の明るさを足す',
      resetTitle: '視線を水平より少し上げ、口元のこわばりをほどく',
      resetTip: '下向きの目線と口元の緊張をほどき、軽く口角を上げて温かい呼吸を入れると警戒モードが和らぎます。',
      balancedTip: '静かな観察力と内省の知性が整っています。疲れを溜めないよう、ときどき視線を遠くへ逃がしましょう。',
      cautions: [
        '先読みや警戒心が強まり、まだ起きていない不安に意識を奪われやすい',
        '内側に向かいすぎて気分が沈みやすく、疲労感や冷えが出やすい',
        '慎重になりすぎて、行動やアウトプットを先延ばしにしやすい'
      ],
      balanceActions: [
        '体を温める（温かい飲み物・首元を温める・日光を浴びる）ことで巡りを上げる',
        '不安を頭の中で膨らませず、今できる最小の行動を1つだけ試してみる',
        '土（安心できる土台）や火（温かさ・外への発散）を足し、視線を上げて気分を開く'
      ],
      excessAlert: '警戒・疲労のサインが強めです。まずは休養と保温を優先し、無理に結論を出さず心身を回復させましょう。',
      boostWhenLow: '内省・休息の余白が控えめ。スマホから少し離れて深呼吸し、静かに自分を整える時間を取りましょう。'
    }
  };

  const CUE_META = [
    { key: 'cue_brow_furrow', label: '眉間のシワ・力み', element: 'wood' },
    { key: 'cue_strong_gaze', label: '目力が強い', element: 'wood' },
    { key: 'cue_tight_lips', label: '口元をギュッと結ぶ', element: 'wood' },
    { key: 'cue_natural_smile', label: '自然な笑顔・目尻下がる', element: 'fire' },
    { key: 'cue_forced_smile', label: '無理な愛想笑い傾向', element: 'fire' },
    { key: 'cue_calm_heavy', label: '脱力した真顔・重い目元', element: 'earth' },
    { key: 'cue_cool_composed', label: '引き締まった無表情・涼しげ', element: 'metal' },
    { key: 'cue_downcast_tired', label: '伏し目がち・疲労／警戒', element: 'water' }
  ];

  const PHYS_FACE_TYPE_META = {
    wood: {
      title: '木形顔',
      shape: '面長・細面・すっきり縦長ライン',
      traits: ['企画力', '向上心', '知的な伸長力'],
      summary: '高めの額や通った縦ラインが特徴の木形。長期的な視点で計画を描き、学びながら伸びていく本質を持ちます。',
      harmonyTip: '考えが先走りやすい時は、口元や目元を緩めて今この瞬間の楽しさ（火）を添えると魅力がぐっと開きます。'
    },
    fire: {
      title: '火形顔',
      shape: '逆三角形・シャープな顎・印象的な目元',
      traits: ['行動力', '直感', '華やかな表現力'],
      summary: 'シャープな顎ラインと印象的な目元が特徴の火形。場の空気を明るく動かし、直感で切り拓く華のある本質を持ちます。',
      harmonyTip: '熱量が高まりやすい日は、一拍置いて深呼吸し、どっしりした落ち着き（土）を足すと推進力が安定します。'
    },
    earth: {
      title: '土形顔',
      shape: '丸顔〜ベース型・安定した顎・豊かな頬',
      traits: ['包容力', '信頼感', 'どっしりした持続力'],
      summary: '安定感のある頬や顎・鼻の土台が特徴の土形。周囲を安心させて受け止め、着実に形にしていく本質を持ちます。',
      harmonyTip: '受け止めすぎて動きが重くなる時は、小さな一歩や新しい刺激（木・火）を足すと流れが軽やかに整います。'
    },
    metal: {
      title: '金形顔',
      shape: '卵型〜四角寄り・左右均整・凛とした輪郭',
      traits: ['審美眼', '判断力', '整える冷静さ'],
      summary: '左右の均整が取れた凛とした輪郭と整った鼻筋が特徴の金形。本質を見抜き、美しく秩序立てていく本質を持ちます。',
      harmonyTip: '引き締まりすぎて硬く見える時は、目尻に柔らかさ（火・水）を添えると親しみやすさと余白が広がります。'
    },
    water: {
      title: '水形顔',
      shape: '丸みと柔らかさ・潤う目元・しなやかな輪郭',
      traits: ['共感力', '柔軟性', '豊かな観察眼'],
      summary: '柔らかな曲線輪郭と潤いある目元が特徴の水形。相手の機微を感じ取り、状況に合わせてしなやかに巡る本質を持ちます。',
      harmonyTip: '内省が深まりすぎる時は、視線を上げて体を温め、外向きの明るさ（火）を少し足すとエネルギーが巡ります。'
    }
  };

  const SANTEI_META = {
    upper: {
      label: '上停優勢',
      zone: '生え際〜眉（額）',
      short: '思考・知性型',
      desc: '額のゾーンが際立つバランス。先見性・分析力・アイデアを練る知的な強みが表れやすい人相です。'
    },
    middle: {
      label: '中停優勢',
      zone: '眉〜鼻先（目・鼻・頬）',
      short: '推進・行動型',
      desc: '目・鼻・頬の中顔面が際立つバランス。意志の強さ・行動力・社会的な推進力が表れやすい人相です。'
    },
    lower: {
      label: '下停優勢',
      zone: '鼻先〜顎先（口・顎）',
      short: '実行・安定型',
      desc: '口元から顎にかけての安定感が際立つバランス。持続力・実行力・生活基盤を築く強さが表れやすい人相です。'
    },
    balanced: {
      label: '三停均等',
      zone: '上・中・下が均整',
      short: 'バランス安定型',
      desc: '上停（思考）・中停（行動）・下停（実行）の比率が整っており、状況に応じて柔軟に力を発揮できる安定バランスです。'
    }
  };

  const PHYS_FEATURE_META = [
    { key: 'phys_broad_forehead', label: '額が広くすっきり', trait: '知性・視野の広さ', element: 'wood' },
    { key: 'phys_defined_brows', label: '眉がはっきり整う', trait: '芯の強さ・決断力', element: 'wood' },
    { key: 'phys_bright_eyes', label: '澄んだ目元・潤い', trait: '表現力・生命力', element: 'fire' },
    { key: 'phys_strong_nose', label: '通った鼻筋・安定小鼻', trait: '推進力・自己軸', element: 'earth' },
    { key: 'phys_full_cheeks', label: 'ハリのある頬', trait: '包容力・社交基盤', element: 'earth' },
    { key: 'phys_balanced_mouth', label: '整った口元・口角', trait: '表現・信頼感', element: 'metal' },
    { key: 'phys_solid_jaw', label: '安定した顎ライン', trait: '持続力・実行力', element: 'metal' },
    { key: 'phys_clear_complexion', label: '明るい顔色・気色', trait: '巡りの良さ・回復力', element: 'water' }
  ];

  const FASHION_ELEMENT_META = {
    wood: {
      title: '木の装い',
      colors: 'グリーン・オリーブ・自然素材',
      impression: 'フレッシュで伸びやか、自然体な爽やかさ',
      suggestWhenNeeded: 'グリーンやオリーブのトップス、爽やかな襟付きシャツなど「木」の要素を顔まわりに足すと、軽やかな前進と切り替えが生まれます。'
    },
    fire: {
      title: '火の装い',
      colors: '赤・ピンク・オレンジ・暖色や差し色',
      impression: '明るく華やかで、親しみやすくエネルギーのある印象',
      suggestWhenNeeded: '暖色系や明るい差し色のトップス、少し存在感のある眼鏡や小物など「火」の要素を顔まわりに足すと、表情がパッと明るく華やぎます。'
    },
    earth: {
      title: '土の装い',
      colors: 'ベージュ・ブラウン・イエロー・アースカラー',
      impression: '穏やかで安心感があり、包み込むような落ち着き',
      suggestWhenNeeded: 'ベージュやブラウン、柔らかなニットなど「土」の要素を顔まわりに足すと、どっしりした安心感と包容力が整います。'
    },
    metal: {
      title: '金の装い',
      colors: '白・グレー・シルバー・モノトーン',
      impression: '清潔感があり洗練された、凛とした均整のある印象',
      suggestWhenNeeded: '白やグレーのクリーンな襟元、メタルフレームの眼鏡、すっきり整ったヘアなど「金」の要素を足すと、印象がシャープに引き締まります。'
    },
    water: {
      title: '水の装い',
      colors: '黒・ネイビー・ブルー・ダークトーン',
      impression: '静かで知的、引き締まったクールな佇まい',
      suggestWhenNeeded: 'ネイビーや黒、深いブルーの落ち感あるトップスなど「水」の要素を顔まわりに足すと、落ち着いた知性と静けさが引き立ちます。'
    }
  };

  const FASHION_STYLE_META = {
    clean: { label: 'きれいめ・清潔感', desc: '端正な襟元やまとまりがあり、信頼感と爽やかさを感じる装いです。' },
    casual: { label: 'ナチュラル・カジュアル', desc: '自然体で親しみやすく、気負わずリラックス感のある装いです。' },
    warm: { label: '穏やか・やわらか', desc: '柔らかい色味や質感で、優しい空気感と安心感を与える装いです。' },
    chic: { label: 'クール・シック', desc: '引き締まったダークトーンや洗練されたラインで、知的に映る装いです。' },
    expressive: { label: '華やか・個性的', desc: '差し色や小物・ヘアのアクセントが効いた、表現力豊かな装いです。' }
  };

  const FASHION_CUE_META = [
    { key: 'fashion_bright_color', label: '顔色を明るくする色', element: 'fire' },
    { key: 'fashion_dark_tone', label: '引き締めるダークトーン', element: 'water' },
    { key: 'fashion_earth_natural', label: 'アース・自然カラー', element: 'earth' },
    { key: 'fashion_eyewear', label: 'メガネ・アイウェア', element: 'metal' },
    { key: 'fashion_accessory_hat', label: '小物・アクセ・帽子', element: 'fire' },
    { key: 'fashion_neat_hair', label: 'すっきり整った髪・襟元', element: 'wood' }
  ];

  function getExpressionPhysiognomySynergy(exprKey, physKey) {
    const ei = ELEMENT_ORDER.indexOf(exprKey);
    const pi = ELEMENT_ORDER.indexOf(physKey);
    if (ei < 0 || pi < 0) return null;
    const eMeta = ELEMENT_META[exprKey];
    const pMeta = ELEMENT_META[physKey];
    const pType = PHYS_FACE_TYPE_META[physKey] ? PHYS_FACE_TYPE_META[physKey].title : `${pMeta.kanji}形顔`;
    const diff = (ei - pi + 5) % 5;
    if (diff === 0) {
      return {
        badge: '比和・一致',
        tone: 'harmony',
        text: `人相本質（${pType}）と今の表情（${eMeta.kanji}）が一致。持ち味が素直に表れ、自然体で力が発揮されやすい状態です。`
      };
    }
    if (diff === 1) {
      return {
        badge: '相生・自然発露',
        tone: 'harmony',
        text: `人相（${pType}）の土台が今の表情（${eMeta.kanji}）を自然に育てています。エネルギーが外へスムーズに巡る好調な掛け合わせです。`
      };
    }
    if (diff === 4) {
      return {
        badge: '相生・内面充電',
        tone: 'support',
        text: `今の表情（${eMeta.kanji}）が人相（${pType}）の土台を養っています。本質を落ち着いて整え、充電するのに向く組み合わせです。`
      };
    }
    if (diff === 2) {
      return {
        badge: '相剋・調整ブレーキ',
        tone: 'tension',
        text: `人相（${pType}）の勢いを今の表情（${eMeta.kanji}）が引き締めて調整中。無理に押し切らず一拍置くとバランスが保てます。`
      };
    }
    return {
      badge: '相剋・ギアチェンジ',
      tone: 'tension',
      text: `今の表情（${eMeta.kanji}）が人相（${pType}）の本来のペースから切り替え中。少し深呼吸して肩の力を抜くと切り替えが楽になります。`
    };
  }

  let wxfStream = null;
  let wxfCameraSeq = 0;
  let wxfCameraRunning = false;
  let wxfFacingMode = 'user';
  let wxfBusy = false;
  let wxfCurrentResult = null;
  let wxfCurrentPreviewUrl = '';
  let wxfAdviceOpen = false;
  let wxfBalanceView = 'combined';
  let wxfHistoryCache = null;
  let wxfHistoryMetaCache = null;
  let wxfStoreReady = false;
  let wxfCloudSyncTimer = null;
  let wxfSyncPromise = null;
  let wxfHeroPhotoReqSeq = 0;
  const wxfPhotoObjectUrlMap = new Map();
  const wxfPhotoFetchInFlight = new Map();
  const wxfPhotoFailedAt = new Map();
  const wxfLocalPhotoDataByEntryId = new Map();
  const wxfPhotoUploadState = new Map();

  function isLightTheme() {
    try {
      return document.documentElement.getAttribute('data-theme-tone') === 'light';
    } catch (_) {
      return false;
    }
  }

  function elemColor(key) {
    const m = ELEMENT_META[key] || ELEMENT_META.earth;
    return isLightTheme() ? m.colorLight : m.colorDark;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isTabActive() {
    const el = document.getElementById('wuxing-face-mode');
    return !!(el && el.classList.contains('active'));
  }

  function getWorkerBaseUrl() {
    if (typeof R2_MEDIA_WORKER_URL === 'string' && R2_MEDIA_WORKER_URL.trim()) {
      return R2_MEDIA_WORKER_URL.trim().replace(/\/+$/, '');
    }
    return DEFAULT_WORKER_URL;
  }

  function setStatus(msg) {
    const el = document.getElementById('wxf-camera-status');
    if (el) el.textContent = msg;
  }

  function setBanner(msg, tone) {
    const el = document.getElementById('wxf-banner');
    if (!el) return;
    if (!msg) {
      el.classList.add('hidden');
      el.textContent = '';
      el.removeAttribute('data-tone');
      return;
    }
    el.setAttribute('data-tone', tone || 'info');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function setBusy(busy) {
    wxfBusy = !!busy;
    const overlay = document.getElementById('wxf-analyzing-overlay');
    if (overlay) overlay.classList.toggle('hidden', !wxfBusy);
    const captureBtn = document.getElementById('wxf-capture-btn');
    if (captureBtn) captureBtn.disabled = wxfBusy || !wxfCameraRunning;
    const fileBtn = document.getElementById('wxf-file-btn');
    if (fileBtn) fileBtn.disabled = wxfBusy;
    const flipBtn = document.getElementById('wxf-flip-btn');
    if (flipBtn) flipBtn.disabled = wxfBusy;
    const viewport = document.getElementById('wxf-viewport');
    if (viewport) viewport.classList.toggle('is-scanning', wxfBusy);
  }

  function setPreviewImage(dataUrl) {
    wxfCurrentPreviewUrl = dataUrl || '';
    const img = document.getElementById('wxf-preview-img');
    const video = document.getElementById('wxf-video');
    const guide = document.getElementById('wxf-guide-svg');
    if (img) {
      if (wxfCurrentPreviewUrl) {
        img.src = wxfCurrentPreviewUrl;
        img.classList.remove('hidden');
      } else {
        img.removeAttribute('src');
        img.classList.add('hidden');
      }
    }
    if (video) {
      video.classList.toggle('hidden', !!wxfCurrentPreviewUrl);
    }
    if (guide) {
      guide.classList.toggle('hidden', !!wxfCurrentPreviewUrl);
    }
  }

  function updateMirrorState() {
    const video = document.getElementById('wxf-video');
    if (video) video.classList.toggle('is-mirrored', wxfFacingMode === 'user');
    const img = document.getElementById('wxf-preview-img');
    if (img) img.classList.remove('is-mirrored');
  }

  function syncWuxingFaceAdviceToggle() {
    const body = document.getElementById('wxf-advice-body');
    const btn = document.getElementById('wxf-advice-toggle-btn');
    const label = document.getElementById('wxf-advice-toggle-label');
    const arrow = document.getElementById('wxf-advice-toggle-arrow');
    if (body) body.classList.toggle('hidden', !wxfAdviceOpen);
    if (btn) btn.setAttribute('aria-expanded', wxfAdviceOpen ? 'true' : 'false');
    if (label) label.textContent = wxfAdviceOpen ? '閉じる' : '詳細';
    if (arrow) arrow.textContent = wxfAdviceOpen ? '▴' : '▾';
  }

  function toggleWuxingFaceAdvice(forceOpen) {
    wxfAdviceOpen = typeof forceOpen === 'boolean' ? forceOpen : !wxfAdviceOpen;
    syncWuxingFaceAdviceToggle();
  }

  function setSyncStatus(msg) {
    const el = document.getElementById('wxf-sync-status');
    if (el) el.textContent = msg || '';
  }

  function isAutoSavePhotoEnabled() {
    try {
      return localStorage.getItem(AUTO_SAVE_PHOTO_KEY) !== 'false';
    } catch (_) {
      return true;
    }
  }

  function syncAutoSaveToggleUi() {
    const enabled = isAutoSavePhotoEnabled();
    const toggle = document.getElementById('wxf-auto-save-toggle');
    if (toggle) toggle.checked = enabled;
    const note = document.getElementById('wxf-privacy-note');
    if (note) {
      note.textContent = enabled
        ? '🔒 顔写真は本人専用の保護領域に保存され、後から履歴で見返せます（削除でサーバーからも消去）'
        : '🔒 自動保存OFF中：顔写真は分析のみに使用し、サーバーには保存されません（結果画面から手動保存も可）';
    }
  }

  function toggleWuxingFaceAutoSave(checked) {
    try {
      localStorage.setItem(AUTO_SAVE_PHOTO_KEY, checked ? 'true' : 'false');
    } catch (_) { }
    syncAutoSaveToggleUi();
  }

  function encodePhotoKeyPath(photoKey) {
    return String(photoKey || '').split('/').map(encodeURIComponent).join('/');
  }

  function dataUrlToBlob(dataUrl) {
    const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/i);
    if (!m) return null;
    const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    try {
      const bin = atob(m[2]);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    } catch (_) {
      return null;
    }
  }

  function cacheLocalPhotoData(entryId, dataUrl) {
    if (!entryId || !dataUrl) return;
    if (wxfLocalPhotoDataByEntryId.has(entryId)) {
      wxfLocalPhotoDataByEntryId.delete(entryId);
    }
    wxfLocalPhotoDataByEntryId.set(entryId, dataUrl);
    while (wxfLocalPhotoDataByEntryId.size > LOCAL_PHOTO_CACHE_LIMIT) {
      const oldestKey = wxfLocalPhotoDataByEntryId.keys().next().value;
      if (oldestKey === undefined) break;
      wxfLocalPhotoDataByEntryId.delete(oldestKey);
    }
  }

  async function getAuthToken(forceRefresh) {
    if (forceRefresh && window.dumpSupabase && window.dumpSupabase.auth && typeof window.dumpSupabase.auth.refreshSession === 'function') {
      try {
        const ref = await window.dumpSupabase.auth.refreshSession();
        if (ref && ref.data && ref.data.session && ref.data.session.access_token) {
          return ref.data.session.access_token;
        }
      } catch (_) { }
    }
    try {
      if (window.dumpAuth && typeof window.dumpAuth.getAccessToken === 'function') {
        return (await window.dumpAuth.getAccessToken()) || '';
      }
    } catch (_) { }
    return '';
  }

  async function uploadWuxingPhotoToServer(dataUrl, retried) {
    const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/i);
    if (!m) throw new Error('invalid_image');
    const mimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    const b64 = m[2];
    const jwt = await getAuthToken(!!retried);
    if (!jwt) throw new Error('unauthorized');

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => {
      try { controller.abort(); } catch (_) { }
    }, 20000) : null;

    try {
      const res = await fetch(getWorkerBaseUrl() + '/wuxing/photo', {
        method: 'POST',
        signal: controller ? controller.signal : undefined,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + jwt
        },
        body: JSON.stringify({ data: b64, mimeType })
      });
      if (res.status === 401 && !retried) {
        return uploadWuxingPhotoToServer(dataUrl, true);
      }
      let data = null;
      try { data = await res.json(); } catch (_) { data = null; }
      if (!res.ok || !data || !data.ok || !data.photoKey) {
        throw new Error((data && data.error) || ('upload_http_' + res.status));
      }
      return { photoKey: String(data.photoKey) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchWuxingPhotoObjectUrlInternal(photoKey, retried) {
    const jwt = await getAuthToken(!!retried);
    if (!jwt) return '';
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => {
      try { controller.abort(); } catch (_) { }
    }, 15000) : null;

    try {
      const res = await fetch(getWorkerBaseUrl() + '/wuxing/photo/' + encodePhotoKeyPath(photoKey), {
        method: 'GET',
        signal: controller ? controller.signal : undefined,
        headers: {
          'Authorization': 'Bearer ' + jwt
        }
      });
      if (res.status === 401 && !retried) {
        return fetchWuxingPhotoObjectUrlInternal(photoKey, true);
      }
      if (!res.ok) {
        wxfPhotoFailedAt.set(photoKey, Date.now());
        return '';
      }
      const blob = await res.blob();
      if (!blob || !blob.size) {
        wxfPhotoFailedAt.set(photoKey, Date.now());
        return '';
      }
      const objUrl = URL.createObjectURL(blob);
      const prev = wxfPhotoObjectUrlMap.get(photoKey);
      if (prev && prev !== objUrl) {
        try { URL.revokeObjectURL(prev); } catch (_) { }
      }
      wxfPhotoObjectUrlMap.set(photoKey, objUrl);
      wxfPhotoFailedAt.delete(photoKey);
      return objUrl;
    } catch (_) {
      wxfPhotoFailedAt.set(photoKey, Date.now());
      return '';
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function loadWuxingPhotoObjectUrl(photoKey) {
    const key = String(photoKey || '').trim();
    if (!key) return '';
    const cached = wxfPhotoObjectUrlMap.get(key);
    if (cached) return cached;
    const failedAt = wxfPhotoFailedAt.get(key) || 0;
    if (failedAt && (Date.now() - failedAt) < PHOTO_RETRY_COOLDOWN_MS) return '';
    const inflight = wxfPhotoFetchInFlight.get(key);
    if (inflight) return inflight;
    const p = fetchWuxingPhotoObjectUrlInternal(key, false).finally(() => {
      wxfPhotoFetchInFlight.delete(key);
    });
    wxfPhotoFetchInFlight.set(key, p);
    return p;
  }

  async function deleteWuxingPhotosFromServer(photoKeys, retried) {
    const keys = Array.from(new Set((Array.isArray(photoKeys) ? photoKeys : []).map((k) => String(k || '').trim()).filter(Boolean)));
    if (!keys.length) return;
    keys.forEach((key) => {
      const objUrl = wxfPhotoObjectUrlMap.get(key);
      if (objUrl) {
        try { URL.revokeObjectURL(objUrl); } catch (_) { }
        wxfPhotoObjectUrlMap.delete(key);
      }
      wxfPhotoFailedAt.delete(key);
    });
    try {
      const jwt = await getAuthToken(!!retried);
      if (!jwt) return;
      const res = await fetch(getWorkerBaseUrl() + '/wuxing/photo', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + jwt
        },
        body: JSON.stringify({ keys })
      });
      if (res.status === 401 && !retried) {
        await deleteWuxingPhotosFromServer(keys, true);
        return;
      }
      if (!res.ok) {
        console.warn('wuxing photo delete failed:', res.status);
      }
    } catch (err) {
      console.warn('wuxing photo delete error:', err);
    }
  }

  function normalizeHistoryEntry(x) {
    if (!x || typeof x !== 'object' || !x.dominant || !ELEMENT_META[x.dominant.key]) return null;
    const entry = {
      id: String(x.id || ('wxf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6))),
      analyzedAt: x.analyzedAt || new Date().toISOString(),
      model: x.model ? String(x.model) : '',
      fallbackUsed: !!x.fallbackUsed,
      dominant: x.dominant,
      elements: x.elements || {},
      excess: x.excess || null,
      cues: x.cues || {}
    };
    if (typeof x.diagnosisMode === 'string' && x.diagnosisMode.trim()) {
      entry.diagnosisMode = x.diagnosisMode.trim();
    }
    if (x.expression && typeof x.expression === 'object' && x.expression.dominant && x.expression.elements) {
      entry.expression = x.expression;
    }
    if (x.physiognomy && typeof x.physiognomy === 'object' && x.physiognomy.faceType && x.physiognomy.elements) {
      entry.physiognomy = x.physiognomy;
    }
    if (x.fashion && typeof x.fashion === 'object') {
      entry.fashion = x.fashion;
    }
    if (typeof x.photoKey === 'string' && x.photoKey.trim()) {
      entry.photoKey = x.photoKey.trim();
    }
    if (typeof x.photoSavedAt === 'string' && x.photoSavedAt.trim()) {
      entry.photoSavedAt = x.photoSavedAt.trim();
    }
    return entry;
  }

  function trimDeletedIds(deletedIds) {
    const src = (deletedIds && typeof deletedIds === 'object') ? deletedIds : {};
    const pairs = Object.entries(src)
      .map(([id, ts]) => [String(id), Number(ts) || 0])
      .filter(([id, ts]) => id && ts > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, DELETED_IDS_LIMIT);
    const out = {};
    for (const [id, ts] of pairs) out[id] = ts;
    return out;
  }

  function loadHistoryMeta() {
    if (wxfHistoryMetaCache && typeof wxfHistoryMetaCache === 'object') return wxfHistoryMetaCache;
    try {
      const raw = localStorage.getItem(HISTORY_META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          wxfHistoryMetaCache = {
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
            clearedAt: Number(parsed.clearedAt) || 0,
            deletedIds: trimDeletedIds(parsed.deletedIds)
          };
          return wxfHistoryMetaCache;
        }
      }
    } catch (_) { }
    wxfHistoryMetaCache = { updatedAt: '', clearedAt: 0, deletedIds: {} };
    return wxfHistoryMetaCache;
  }

  function saveHistoryMeta(meta) {
    wxfHistoryMetaCache = {
      updatedAt: (meta && typeof meta.updatedAt === 'string') ? meta.updatedAt : new Date().toISOString(),
      clearedAt: Number(meta && meta.clearedAt) || 0,
      deletedIds: trimDeletedIds(meta && meta.deletedIds)
    };
    try {
      localStorage.setItem(HISTORY_META_KEY, JSON.stringify(wxfHistoryMetaCache));
    } catch (_) { }
    return wxfHistoryMetaCache;
  }

  function loadHistory() {
    if (Array.isArray(wxfHistoryCache)) return wxfHistoryCache;
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) {
        wxfHistoryCache = [];
        return wxfHistoryCache;
      }
      const parsed = JSON.parse(raw);
      wxfHistoryCache = Array.isArray(parsed)
        ? parsed.map(normalizeHistoryEntry).filter(Boolean).slice(0, HISTORY_LIMIT)
        : [];
    } catch (_) {
      wxfHistoryCache = [];
    }
    return wxfHistoryCache;
  }

  function saveHistory(list, metaPatch) {
    const normalized = (Array.isArray(list) ? list : [])
      .map(normalizeHistoryEntry)
      .filter(Boolean)
      .sort((a, b) => (Date.parse(b.analyzedAt) || 0) - (Date.parse(a.analyzedAt) || 0));
    const kept = normalized.slice(0, HISTORY_LIMIT);
    const evicted = normalized.slice(HISTORY_LIMIT);
    wxfHistoryCache = kept;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(kept));
    } catch (_) { }
    if (metaPatch !== false) {
      const curMeta = loadHistoryMeta();
      saveHistoryMeta({
        updatedAt: (metaPatch && metaPatch.updatedAt) || new Date().toISOString(),
        clearedAt: (metaPatch && metaPatch.clearedAt != null) ? metaPatch.clearedAt : curMeta.clearedAt,
        deletedIds: (metaPatch && metaPatch.deletedIds) ? metaPatch.deletedIds : curMeta.deletedIds
      });
    }
    return evicted.map((x) => x.photoKey).filter(Boolean);
  }

  function pushHistory(result) {
    const entry = normalizeHistoryEntry({
      id: 'wxf_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      analyzedAt: result.analyzedAt || new Date().toISOString(),
      model: result.model || '',
      fallbackUsed: !!result.fallbackUsed,
      diagnosisMode: result.diagnosisMode || '',
      dominant: result.dominant,
      elements: result.elements,
      excess: result.excess,
      cues: result.cues || {},
      expression: result.expression || null,
      physiognomy: result.physiognomy || null,
      fashion: result.fashion || null,
      photoKey: result.photoKey || '',
      photoSavedAt: result.photoSavedAt || ''
    });
    const evictedPhotoKeys = saveHistory([entry, ...loadHistory()]);
    return { entry, evictedPhotoKeys };
  }

  function mergeEntryPair(a, b) {
    const ta = Date.parse(a.photoSavedAt || '') || 0;
    const tb = Date.parse(b.photoSavedAt || '') || 0;
    const base = { ...(ta >= tb ? b : a), ...(ta >= tb ? a : b) };
    if (!base.photoKey) {
      if (a.photoKey) {
        base.photoKey = a.photoKey;
        if (a.photoSavedAt) base.photoSavedAt = a.photoSavedAt;
      } else if (b.photoKey) {
        base.photoKey = b.photoKey;
        if (b.photoSavedAt) base.photoSavedAt = b.photoSavedAt;
      }
    }
    if (!base.diagnosisMode) base.diagnosisMode = a.diagnosisMode || b.diagnosisMode || '';
    if (!base.expression) base.expression = a.expression || b.expression || null;
    if (!base.physiognomy) base.physiognomy = a.physiognomy || b.physiognomy || null;
    if (!base.fashion) base.fashion = a.fashion || b.fashion || null;
    return normalizeHistoryEntry(base);
  }

  function mergeHistoryState(localList, localMeta, cloudList, cloudMeta) {
    const clearedAt = Math.max(Number(localMeta && localMeta.clearedAt) || 0, Number(cloudMeta && cloudMeta.clearedAt) || 0);
    const mergedDeleted = {};
    const applyDel = (src) => {
      Object.entries(src || {}).forEach(([id, ts]) => {
        const n = Number(ts) || 0;
        if (!id || n <= 0) return;
        mergedDeleted[id] = Math.max(mergedDeleted[id] || 0, n);
      });
    };
    applyDel(localMeta && localMeta.deletedIds);
    applyDel(cloudMeta && cloudMeta.deletedIds);
    const deletedIds = trimDeletedIds(mergedDeleted);

    const byId = new Map();
    const ingest = (list) => {
      (Array.isArray(list) ? list : []).forEach((raw) => {
        const item = normalizeHistoryEntry(raw);
        if (!item) return;
        const ts = Date.parse(item.analyzedAt) || 0;
        if (clearedAt && ts <= clearedAt) return;
        if (deletedIds[item.id]) return;
        const prev = byId.get(item.id);
        byId.set(item.id, prev ? mergeEntryPair(prev, item) : item);
      });
    };
    ingest(cloudList);
    ingest(localList);

    const allSorted = Array.from(byId.values())
      .sort((a, b) => (Date.parse(b.analyzedAt) || 0) - (Date.parse(a.analyzedAt) || 0));
    const entries = allSorted.slice(0, HISTORY_LIMIT);
    const keptIds = new Set(entries.map((x) => x.id));
    const evictedPhotoKeys = allSorted
      .slice(HISTORY_LIMIT)
      .filter((x) => x.photoKey)
      .map((x) => x.photoKey);

    // クラウドから消えた・ローカルにのみあった写真キーの誤削除を避けるため、
    // ここで evictedPhotoKeys に入るのは上限50件を超えて押し出されたもののみ
    const localIds = new Set((Array.isArray(localList) ? localList : []).map((x) => x && x.id).filter(Boolean));
    const cloudById = new Map((Array.isArray(cloudList) ? cloudList : []).filter(Boolean).map((x) => [x.id, x]));
    const localChanged = entries.length !== (Array.isArray(localList) ? localList.length : 0)
      || entries.some((e, idx) => {
        const l = localList && localList[idx];
        return !l || l.id !== e.id || (l.photoKey || '') !== (e.photoKey || '');
      })
      || clearedAt !== (Number(localMeta && localMeta.clearedAt) || 0)
      || Object.keys(deletedIds).length !== Object.keys((localMeta && localMeta.deletedIds) || {}).length;

    const cloudChanged = entries.length !== (Array.isArray(cloudList) ? cloudList.length : 0)
      || entries.some((e, idx) => {
        const c = cloudList && cloudList[idx];
        return !c || c.id !== e.id || (c.photoKey || '') !== (e.photoKey || '');
      })
      || clearedAt !== (Number(cloudMeta && cloudMeta.clearedAt) || 0)
      || Object.keys(deletedIds).length !== Object.keys((cloudMeta && cloudMeta.deletedIds) || {}).length
      || entries.some((e) => {
        const c = cloudById.get(e.id);
        return !c || (!!e.photoKey && !c.photoKey);
      });

    // ローカルのみにあり deleted/cleared により除外されたデータが存在するか確認
    const localHadEvicted = Array.from(localIds).some((id) => !keptIds.has(id));

    return {
      entries,
      meta: {
        updatedAt: new Date().toISOString(),
        clearedAt,
        deletedIds
      },
      evictedPhotoKeys,
      localChanged: localChanged || localHadEvicted,
      cloudChanged
    };
  }

  async function ensureWuxingCloudStore() {
    if (wxfStoreReady || typeof callAPI !== 'function') return;
    try {
      await callAPI('addConfigRecord', {
        folder: WXF_CLOUD_FOLDER,
        file: WXF_CLOUD_FILE
      }, { silent: true });
      wxfStoreReady = true;
    } catch (_) { }
  }

  function parseCloudHistorySnapshot(row) {
    if (!row || row.content == null) return null;
    try {
      const payload = JSON.parse(row.content);
      if (!payload || !Array.isArray(payload.entries)) return null;
      const updatedAtMs = Date.parse(payload.updatedAt || '') || 0;
      return {
        cloudId: row.id != null ? String(row.id) : '',
        entries: payload.entries.map(normalizeHistoryEntry).filter(Boolean),
        meta: {
          updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : '',
          clearedAt: Number(payload.clearedAt) || 0,
          deletedIds: trimDeletedIds(payload.deletedIds)
        },
        updatedAtMs
      };
    } catch (_) {
      return null;
    }
  }

  async function fetchCloudHistorySnapshot() {
    if (typeof callAPI !== 'function') return null;
    const items = await callAPI('getFolderFileItems', {
      folder: WXF_CLOUD_FOLDER,
      file: WXF_CLOUD_FILE
    }, { silent: true });
    if (!Array.isArray(items) || !items.length) return null;
    const parsed = items.map(parseCloudHistorySnapshot).filter(Boolean)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    if (!parsed.length) return null;
    parsed[0].extraIds = parsed.slice(1).map((p) => p.cloudId).filter(Boolean);
    return parsed[0];
  }

  async function publishWuxingFaceHistory(prefetched) {
    if (typeof callAPI !== 'function') return false;
    setSyncStatus('同期中…');
    await ensureWuxingCloudStore();
    const existing = prefetched === undefined ? await fetchCloudHistorySnapshot() : prefetched;
    const localList = loadHistory();
    const localMeta = loadHistoryMeta();
    const merged = mergeHistoryState(
      localList,
      localMeta,
      existing ? existing.entries : [],
      existing ? existing.meta : { updatedAt: '', clearedAt: 0, deletedIds: {} }
    );
    const updatedAt = new Date().toISOString();
    const payload = JSON.stringify({
      v: 1,
      updatedAt,
      clearedAt: merged.meta.clearedAt,
      deletedIds: merged.meta.deletedIds,
      entries: merged.entries
    });

    if (typeof upsertSystemSnapshotRecord === 'function') {
      await upsertSystemSnapshotRecord({
        cloudId: existing && existing.cloudId,
        extraIds: existing && existing.extraIds,
        folder: WXF_CLOUD_FOLDER,
        file: WXF_CLOUD_FILE,
        content: payload
      });
    } else {
      const res = await callAPI('addDataRecord', {
        folder: WXF_CLOUD_FOLDER,
        file: WXF_CLOUD_FILE,
        content: payload
      }, { silent: true });
      if (!res || !res.success) throw new Error('wxf_sync_failed');
    }

    saveHistory(merged.entries, {
      updatedAt,
      clearedAt: merged.meta.clearedAt,
      deletedIds: merged.meta.deletedIds
    });
    if (merged.evictedPhotoKeys.length) {
      deleteWuxingPhotosFromServer(merged.evictedPhotoKeys);
    }
    setSyncStatus('☁️ 同期済み');
    return true;
  }

  function queueWuxingFaceHistorySync() {
    if (wxfCloudSyncTimer) clearTimeout(wxfCloudSyncTimer);
    setSyncStatus('同期待ち…');
    wxfCloudSyncTimer = setTimeout(() => {
      wxfCloudSyncTimer = null;
      publishWuxingFaceHistory().catch(() => {
        setSyncStatus('オフライン（端末保存）');
      });
    }, 350);
  }

  async function syncWuxingFaceHistory(options) {
    options = options || {};
    if (typeof callAPI !== 'function') return null;
    const wantRender = options.render !== false;
    if (wxfSyncPromise) {
      try { await wxfSyncPromise; } catch (_) { }
      if (wantRender) {
        renderHistory();
        updateHomeWuxingFaceBadge();
      }
      return null;
    }

    wxfSyncPromise = (async () => {
      try {
        const snap = await fetchCloudHistorySnapshot();
        const localList = loadHistory();
        const localMeta = loadHistoryMeta();
        if (!snap) {
          if (localList.length || localMeta.clearedAt || Object.keys(localMeta.deletedIds).length) {
            await publishWuxingFaceHistory(null);
          } else {
            setSyncStatus('');
          }
          return;
        }
        const merged = mergeHistoryState(localList, localMeta, snap.entries, snap.meta);
        if (merged.localChanged) {
          saveHistory(merged.entries, {
            updatedAt: snap.meta.updatedAt || new Date().toISOString(),
            clearedAt: merged.meta.clearedAt,
            deletedIds: merged.meta.deletedIds
          });
        }
        if (merged.evictedPhotoKeys.length) {
          deleteWuxingPhotosFromServer(merged.evictedPhotoKeys);
        }
        if (merged.cloudChanged) {
          await publishWuxingFaceHistory(snap);
        } else {
          setSyncStatus('☁️ 同期済み');
        }
        if (wantRender) {
          renderHistory();
          updateHomeWuxingFaceBadge();
          if (wxfCurrentResult && wxfCurrentResult.id) {
            const refreshed = loadHistory().find((x) => x.id === wxfCurrentResult.id);
            if (refreshed && (refreshed.photoKey || '') !== (wxfCurrentResult.photoKey || '')) {
              wxfCurrentResult = refreshed;
              updateResultPhotoUi(refreshed);
            }
          }
        }
      } catch (_) {
        setSyncStatus('オフライン（端末保存）');
      }
    })().finally(() => {
      wxfSyncPromise = null;
    });

    return wxfSyncPromise;
  }

  function formatShortTime(iso) {
    try {
      const dt = new Date(iso);
      if (Number.isNaN(dt.getTime())) return '';
      const now = new Date();
      const sameDay = dt.getFullYear() === now.getFullYear()
        && dt.getMonth() === now.getMonth()
        && dt.getDate() === now.getDate();
      const hh = String(dt.getHours()).padStart(2, '0');
      const mm = String(dt.getMinutes()).padStart(2, '0');
      if (sameDay) return `今日 ${hh}:${mm}`;
      return `${dt.getMonth() + 1}/${dt.getDate()} ${hh}:${mm}`;
    } catch (_) {
      return '';
    }
  }

  function isExcessState(result) {
    if (!result) return false;
    const domKey = result.dominant && result.dominant.key;
    const domScore = Number(result.elements && result.elements[domKey] && result.elements[domKey].score) || 0;
    const excScore = Number(result.excess && result.excess.score) || 0;
    const forcedSmile = Number(result.cues && result.cues.cue_forced_smile && result.cues.cue_forced_smile.probability) || 0;
    return excScore >= 1.75 || domScore >= 3.2 || (domKey === 'fire' && forcedSmile >= 0.55);
  }

  function getSecondaryElement(result) {
    if (!result || !result.elements || !result.dominant) return null;
    const domKey = result.dominant.key;
    let best = null;
    for (const k of ELEMENT_ORDER) {
      if (k === domKey) continue;
      const item = result.elements[k];
      const sc = Number(item && item.score) || 0;
      if (sc >= 2.35 && (!best || sc > best.score)) {
        best = { key: k, score: sc, score100: Number(item.score100) || Math.round((sc / 4) * 100) };
      }
    }
    return best;
  }

  function getWeakestElement(result) {
    if (!result || !result.elements || !result.dominant) return null;
    const domKey = result.dominant.key;
    let lowest = null;
    for (const k of ELEMENT_ORDER) {
      if (k === domKey) continue;
      const item = result.elements[k];
      if (!item) continue;
      const rawPct = Number(item.score100);
      const score100 = Number.isFinite(rawPct)
        ? Math.round(rawPct)
        : Math.round(((Number(item.score) || 0) / 4) * 100);
      if (!lowest || score100 < lowest.score100) {
        lowest = { key: k, score100 };
      }
    }
    return lowest;
  }

  function updateHomeWuxingFaceBadge() {
    const subEl = document.getElementById('home-wuxing-face-sub');
    if (!subEl) return;
    const list = loadHistory();
    if (!list.length) {
      subEl.textContent = '表情・人相・装いから五行バランス分析';
      return;
    }
    const latest = list[0];
    const meta = ELEMENT_META[latest.dominant.key];
    if (!meta) {
      subEl.textContent = '表情・人相・装いから五行バランス分析';
      return;
    }
    const score100 = latest.elements && latest.elements[meta.key]
      ? Math.round(Number(latest.elements[meta.key].score100) || 0)
      : null;
    const ftKey = latest.physiognomy && latest.physiognomy.faceType && latest.physiognomy.faceType.key;
    const ftTitle = ftKey && PHYS_FACE_TYPE_META[ftKey] ? PHYS_FACE_TYPE_META[ftKey].title : '';
    const t = formatShortTime(latest.analyzedAt);
    subEl.textContent = `前回: ${meta.emoji}${meta.kanji}${score100 != null ? ` ${score100}%` : ''}${ftTitle ? `（${ftTitle}）` : ''}${t ? ` · ${t}` : ''}`;
  }

  function renderWuxingRadarSvg(elements, overlayElements) {
    const cx = 140;
    const cy = 128;
    const maxR = 80;
    const light = isLightTheme();
    const ringStroke = light ? 'rgba(15, 23, 42, 0.14)' : 'rgba(148, 163, 184, 0.22)';
    const spokeStroke = light ? 'rgba(15, 23, 42, 0.10)' : 'rgba(148, 163, 184, 0.16)';
    const textMain = light ? '#0f172a' : '#f1f5f9';
    const textSub = light ? '#475569' : '#94a3b8';

    const angleAt = (i) => (-Math.PI / 2) + (i * 2 * Math.PI) / 5;
    const pt = (i, ratio) => {
      const a = angleAt(i);
      return {
        x: cx + Math.cos(a) * maxR * ratio,
        y: cy + Math.sin(a) * maxR * ratio
      };
    };

    const ringHtml = [0.25, 0.5, 0.75, 1].map((r) => {
      const pts = ELEMENT_ORDER.map((_, i) => {
        const p = pt(i, r);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="${ringStroke}" stroke-width="1"/>`;
    }).join('');

    const spokesHtml = ELEMENT_ORDER.map((_, i) => {
      const p = pt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="${spokeStroke}" stroke-width="1"/>`;
    }).join('');

    let overlayHtml = '';
    if (overlayElements && typeof overlayElements === 'object') {
      const ovPts = ELEMENT_ORDER.map((k, i) => {
        const rawPct = Number(overlayElements[k] && overlayElements[k].score100);
        const pct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
        const ratio = 0.14 + (pct / 100) * 0.86;
        return pt(i, ratio);
      });
      const ovStr = ovPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
      const ovStroke = light ? 'rgba(71, 85, 105, 0.65)' : 'rgba(226, 232, 240, 0.58)';
      overlayHtml = `<polygon points="${ovStr}" fill="none" stroke="${ovStroke}" stroke-width="1.6" stroke-dasharray="4 3" stroke-linejoin="round"/>`;
    }

    const valPts = ELEMENT_ORDER.map((k, i) => {
      const rawPct = Number(elements && elements[k] && elements[k].score100);
      const pct = Number.isFinite(rawPct) ? Math.max(0, Math.min(100, rawPct)) : 0;
      const ratio = 0.14 + (pct / 100) * 0.86;
      return pt(i, ratio);
    });
    const polyStr = valPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    const domKey = ELEMENT_ORDER.reduce((best, k) => {
      const bs = Number(elements && elements[best] && elements[best].score100) || 0;
      const cs = Number(elements && elements[k] && elements[k].score100) || 0;
      return cs > bs ? k : best;
    }, 'wood');
    const domColor = elemColor(domKey);

    const dotsHtml = ELEMENT_ORDER.map((k, i) => {
      const p = valPts[i];
      const col = elemColor(k);
      return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.8" fill="${col}" stroke="${light ? '#ffffff' : '#0b1021'}" stroke-width="1.8"/>`;
    }).join('');

    const labelsHtml = ELEMENT_ORDER.map((k, i) => {
      const meta = ELEMENT_META[k];
      const rawPct = Number(elements && elements[k] && elements[k].score100);
      const pct = Number.isFinite(rawPct) ? Math.round(rawPct) : 0;
      const lp = pt(i, 1.29);
      const col = elemColor(k);
      return `<g>
        <text x="${lp.x.toFixed(1)}" y="${(lp.y - 4).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="13" font-weight="900" fill="${col}">${meta.kanji}</text>
        <text x="${lp.x.toFixed(1)}" y="${(lp.y + 12).toFixed(1)}" text-anchor="middle" dominant-baseline="middle" font-size="10.5" font-weight="800" fill="${textMain}">${pct}<tspan font-size="8.5" fill="${textSub}">%</tspan></text>
      </g>`;
    }).join('');

    return `<svg viewBox="0 0 280 256" class="wxf-radar-svg" role="img" aria-label="五行バランス五角形レーダーチャート">
      ${ringHtml}
      ${spokesHtml}
      ${overlayHtml}
      <polygon points="${polyStr}" fill="${domColor}" fill-opacity="${light ? '0.20' : '0.26'}" stroke="${domColor}" stroke-width="2.2" stroke-linejoin="round"/>
      ${dotsHtml}
      ${labelsHtml}
    </svg>`;
  }

  function renderBalanceSection(result) {
    const hasPhys = !!(result && result.physiognomy && result.physiognomy.elements);
    const hasExpr = !!(result && result.expression && result.expression.elements);
    const hasFashion = !!(result && result.fashion && result.fashion.visible && result.fashion.elements);
    const tabsWrap = document.getElementById('wxf-balance-tabs');
    const legendEl = document.getElementById('wxf-radar-legend');
    const legendMainEl = document.getElementById('wxf-radar-legend-main');
    const radarWrap = document.getElementById('wxf-radar-wrap');
    const barsEl = document.getElementById('wxf-bars');

    let activeMode = hasPhys ? (wxfBalanceView || 'combined') : 'combined';
    if (activeMode === 'fashion' && !hasFashion) activeMode = 'combined';
    if (tabsWrap) {
      tabsWrap.classList.toggle('hidden', !hasPhys);
      tabsWrap.querySelectorAll('.wxf-seg-btn').forEach((btn) => {
        const view = btn.getAttribute('data-view');
        if (view === 'fashion') {
          btn.classList.toggle('hidden', !hasFashion);
        }
        const isAct = view === activeMode;
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
    }

    let activeElements = (result && result.elements) || {};
    let overlayElements = null;
    if (hasPhys && activeMode === 'expression' && hasExpr) {
      activeElements = result.expression.elements;
    } else if (hasPhys && activeMode === 'physiognomy') {
      activeElements = result.physiognomy.elements;
    } else if (hasFashion && activeMode === 'fashion') {
      activeElements = result.fashion.elements;
    } else if (hasPhys) {
      overlayElements = result.physiognomy.elements;
    }

    if (legendEl) {
      legendEl.classList.toggle('hidden', !(hasPhys && activeMode === 'combined'));
    }
    if (legendMainEl) {
      legendMainEl.textContent = hasFashion
        ? '実線: 総合（表情50%＋人相30%＋装い20%）'
        : '実線: 総合（表情60%＋人相40%）';
    }
    if (radarWrap) {
      radarWrap.innerHTML = renderWuxingRadarSvg(activeElements, overlayElements);
    }

    const activeDomKey = ELEMENT_ORDER.reduce((best, k) => {
      const bs = Number(activeElements && activeElements[best] && activeElements[best].score100) || 0;
      const cs = Number(activeElements && activeElements[k] && activeElements[k].score100) || 0;
      return cs > bs ? k : best;
    }, (result && result.dominant && result.dominant.key) || 'wood');

    if (barsEl) {
      barsEl.innerHTML = ELEMENT_ORDER.map((k) => {
        const meta = ELEMENT_META[k];
        const item = activeElements[k] || {};
        const pct = Math.max(0, Math.min(100, Math.round(Number(item.score100) || 0)));
        const col = elemColor(k);
        const isDom = k === activeDomKey;
        let splitHtml = '';
        if (hasPhys && activeMode === 'combined') {
          const ePct = item.expressionScore100 != null
            ? Math.round(Number(item.expressionScore100) || 0)
            : (hasExpr && result.expression.elements[k] ? Math.round(Number(result.expression.elements[k].score100) || 0) : null);
          const pPct = item.physiognomyScore100 != null
            ? Math.round(Number(item.physiognomyScore100) || 0)
            : Math.round(Number(result.physiognomy.elements[k] && result.physiognomy.elements[k].score100) || 0);
          const fPct = hasFashion
            ? (item.fashionScore100 != null
              ? Math.round(Number(item.fashionScore100) || 0)
              : Math.round(Number(result.fashion.elements[k] && result.fashion.elements[k].score100) || 0))
            : null;
          if (ePct != null) {
            splitHtml = `<span class="wxf-bar-split">表${ePct} · 相${pPct}${fPct != null ? ` · 装${fPct}` : ''}</span>`;
          }
        }
        return `<div class="wxf-bar-row${isDom ? ' is-dominant' : ''}">
          <div class="wxf-bar-head">
            <span class="wxf-bar-label" style="color:${col}">${meta.emoji} ${meta.kanji} <span class="wxf-bar-mode">${esc(meta.mode.replace('モード', ''))}</span></span>
            <span class="wxf-bar-right">${splitHtml}<span class="wxf-bar-pct" style="color:${col}">${pct}%</span></span>
          </div>
          <div class="wxf-bar-track">
            <div class="wxf-bar-fill" style="width:${Math.max(3, pct)}%;background:${col}"></div>
          </div>
        </div>`;
      }).join('');
    }
  }

  function setWuxingFaceBalanceView(mode) {
    if (mode !== 'combined' && mode !== 'expression' && mode !== 'physiognomy' && mode !== 'fashion') return;
    wxfBalanceView = mode;
    if (wxfCurrentResult) {
      renderBalanceSection(wxfCurrentResult);
    }
  }

  function renderPhysiognomySection(result) {
    const card = document.getElementById('wxf-phys-card');
    if (!card) return;
    const phys = result && result.physiognomy;
    if (!phys || !phys.faceType || !ELEMENT_META[phys.faceType.key]) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    const ftKey = phys.faceType.key;
    const ftMeta = ELEMENT_META[ftKey];
    const pInfo = PHYS_FACE_TYPE_META[ftKey] || PHYS_FACE_TYPE_META.earth;
    const light = isLightTheme();
    const ftCol = elemColor(ftKey);
    const ftScore = Math.round(Number(phys.elements && phys.elements[ftKey] && phys.elements[ftKey].score100) || 0);

    const typePill = document.getElementById('wxf-phys-type-pill');
    if (typePill) {
      typePill.textContent = `${ftMeta.emoji} ${pInfo.title}${ftScore > 0 ? ` ${ftScore}%` : ''}`;
      typePill.style.color = ftCol;
      typePill.style.borderColor = light ? ftMeta.borderLight : ftMeta.borderDark;
      typePill.style.background = light ? ftMeta.softLight : ftMeta.softDark;
    }

    const titleEl = document.getElementById('wxf-phys-type-title');
    if (titleEl) {
      titleEl.textContent = `${ftMeta.emoji} ${pInfo.title}`;
      titleEl.style.color = ftCol;
    }
    const shapeEl = document.getElementById('wxf-phys-type-shape');
    if (shapeEl) shapeEl.textContent = pInfo.shape;

    const traitsEl = document.getElementById('wxf-phys-traits');
    if (traitsEl) {
      traitsEl.innerHTML = (pInfo.traits || []).map((t) => `<span class="wxf-phys-trait-tag">${esc(t)}</span>`).join('');
    }
    const descEl = document.getElementById('wxf-phys-desc');
    if (descEl) descEl.textContent = pInfo.summary;

    // Santei balance
    const santei = phys.santei || { key: 'balanced', probabilities: {} };
    const sKey = SANTEI_META[santei.key] ? santei.key : 'balanced';
    const sMeta = SANTEI_META[sKey];
    const sLabel = document.getElementById('wxf-santei-label');
    if (sLabel) sLabel.textContent = `${sMeta.label}（${sMeta.short}）`;
    const sDesc = document.getElementById('wxf-santei-desc');
    if (sDesc) sDesc.textContent = sMeta.desc;

    const sBarsEl = document.getElementById('wxf-santei-bars');
    if (sBarsEl) {
      const probs = santei.probabilities || {};
      const rawU = Math.max(0.05, Number(probs.upper) || 0);
      const rawM = Math.max(0.05, Number(probs.middle) || 0);
      const rawL = Math.max(0.05, Number(probs.lower) || 0);
      const sum = rawU + rawM + rawL || 1;
      const rows = [
        { key: 'upper', label: '上停（額）', pct: Math.round((rawU / sum) * 100) },
        { key: 'middle', label: '中停（目鼻）', pct: Math.round((rawM / sum) * 100) },
        { key: 'lower', label: '下停（口顎）', pct: Math.max(1, 100 - Math.round((rawU / sum) * 100) - Math.round((rawM / sum) * 100)) }
      ];
      sBarsEl.innerHTML = rows.map((r) => {
        const isTop = sKey === 'balanced' || sKey === r.key;
        return `<div class="wxf-santei-row">
          <span class="wxf-santei-name${isTop ? ' is-top' : ''}">${r.label}</span>
          <div class="wxf-santei-track"><div class="wxf-santei-fill${isTop ? ' is-top' : ''}" style="width:${Math.max(8, Math.min(100, r.pct))}%"></div></div>
          <span class="wxf-santei-pct">${r.pct}%</span>
        </div>`;
      }).join('');
    }

    // Physiognomy feature cues
    const featEl = document.getElementById('wxf-phys-features');
    if (featEl) {
      const feats = phys.features || {};
      const allRanked = PHYS_FEATURE_META
        .map((fm) => {
          const p = Number(feats[fm.key] && feats[fm.key].probability);
          return { ...fm, prob: Number.isFinite(p) ? p : 0 };
        })
        .sort((a, b) => b.prob - a.prob);
      let shown = allRanked.filter((x) => x.prob >= 0.45);
      if (shown.length < 2) {
        shown = allRanked.filter((x) => x.prob >= 0.25).slice(0, 3);
      }
      if (shown.length) {
        featEl.innerHTML = shown.map((x) => {
          const meta = ELEMENT_META[x.element] || ELEMENT_META.earth;
          const col = elemColor(meta.key);
          const pct = Math.round(x.prob * 100);
          return `<span class="wxf-cue-chip" style="border-color:${light ? meta.borderLight : meta.borderDark};color:${col};background:${light ? meta.softLight : meta.softDark}">
            <span>${meta.kanji}</span>
            <span>${esc(x.label)}</span>
            <span class="wxf-cue-pct">${pct}%</span>
          </span>`;
        }).join('');
      } else {
        featEl.innerHTML = `<span class="wxf-cue-empty">穏やかで均整の取れたバランス型の顔立ちです</span>`;
      }
    }
  }

  function renderFashionSection(result) {
    const card = document.getElementById('wxf-fashion-card');
    if (!card) return;
    const fash = result && result.fashion;
    if (!fash || !fash.visible || !fash.dominant || !ELEMENT_META[fash.dominant.key]) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');

    const fKey = fash.dominant.key;
    const fElemMeta = ELEMENT_META[fKey];
    const fInfo = FASHION_ELEMENT_META[fKey] || FASHION_ELEMENT_META.earth;
    const stKey = fash.style && FASHION_STYLE_META[fash.style.key] ? fash.style.key : 'casual';
    const stInfo = FASHION_STYLE_META[stKey];
    const fCol = elemColor(fKey);
    const light = isLightTheme();
    const fScore = Math.round(Number(fash.elements && fash.elements[fKey] && fash.elements[fKey].score100) || 0);
    const harmonyPct = Math.round(Number(fash.harmony && fash.harmony.score100) || 0);

    const pillEl = document.getElementById('wxf-fashion-elem-pill');
    if (pillEl) {
      pillEl.textContent = `${fElemMeta.emoji} ${fInfo.title}${fScore > 0 ? ` ${fScore}%` : ''}`;
      pillEl.style.color = fCol;
      pillEl.style.borderColor = light ? fElemMeta.borderLight : fElemMeta.borderDark;
      pillEl.style.background = light ? fElemMeta.softLight : fElemMeta.softDark;
    }

    const titleEl = document.getElementById('wxf-fashion-title');
    if (titleEl) {
      titleEl.textContent = `${fElemMeta.emoji} ${fInfo.title} · ${stInfo.label}`;
      titleEl.style.color = fCol;
    }
    const harmEl = document.getElementById('wxf-fashion-harmony-pill');
    if (harmEl) {
      harmEl.textContent = `顔立ちとの調和度 ${harmonyPct}%`;
    }
    const descEl = document.getElementById('wxf-fashion-desc');
    if (descEl) {
      const harmNote = harmonyPct >= 75
        ? '顔立ち・表情とよく噛み合い、雰囲気を美しく引き立てています。'
        : harmonyPct >= 45
          ? '自然に馴染んでおり、落ち着いたまとまりがあります。'
          : '装い情報の見え方は控えめ、または別テイストを試す余白があります。';
      descEl.textContent = `${stInfo.desc}（傾向: ${fInfo.colors}） ${harmNote}`;
    }

    const cuesEl = document.getElementById('wxf-fashion-cues');
    if (cuesEl) {
      const cues = fash.cues || {};
      const allRanked = FASHION_CUE_META
        .map((cm) => {
          const p = Number(cues[cm.key] && cues[cm.key].probability);
          return { ...cm, prob: Number.isFinite(p) ? p : 0 };
        })
        .sort((a, b) => b.prob - a.prob);
      let shown = allRanked.filter((x) => x.prob >= 0.45);
      if (shown.length < 2) {
        shown = allRanked.filter((x) => x.prob >= 0.25).slice(0, 2);
      }
      if (shown.length) {
        cuesEl.innerHTML = shown.map((x) => {
          const meta = ELEMENT_META[x.element] || ELEMENT_META.earth;
          const col = elemColor(meta.key);
          const pct = Math.round(x.prob * 100);
          return `<span class="wxf-cue-chip" style="border-color:${light ? meta.borderLight : meta.borderDark};color:${col};background:${light ? meta.softLight : meta.softDark}">
            <span>${meta.kanji}</span>
            <span>${esc(x.label)}</span>
            <span class="wxf-cue-pct">${pct}%</span>
          </span>`;
        }).join('');
      } else {
        cuesEl.innerHTML = `<span class="wxf-cue-empty">シンプルでミニマルな顔まわりの装いです</span>`;
      }
    }
  }

  function renderResult(result, opts) {
    opts = opts || {};
    const section = document.getElementById('wxf-result-section');
    const camSection = document.getElementById('wxf-camera-section');
    if (!section) return;

    if (!result || !result.dominant || !ELEMENT_META[result.dominant.key]) {
      section.classList.add('hidden');
      if (camSection) camSection.classList.remove('hidden');
      return;
    }

    wxfCurrentResult = result;
    wxfBalanceView = 'combined';
    section.classList.remove('hidden');
    if (camSection && !opts.keepCameraVisible) {
      camSection.classList.add('hidden');
    }

    const domKey = result.dominant.key;
    const domMeta = ELEMENT_META[domKey];
    const hasPhys = !!(result.physiognomy && result.physiognomy.faceType && ELEMENT_META[result.physiognomy.faceType.key]);
    const hasFashion = !!(result.fashion && result.fashion.visible && result.fashion.dominant && ELEMENT_META[result.fashion.dominant.key]);
    const exprDomKey = (result.expression && result.expression.dominant && ELEMENT_META[result.expression.dominant.key])
      ? result.expression.dominant.key
      : domKey;
    const exprDomMeta = ELEMENT_META[exprDomKey];
    const physDomKey = hasPhys ? result.physiognomy.faceType.key : '';
    const physDomMeta = hasPhys ? ELEMENT_META[physDomKey] : null;
    const physTypeInfo = hasPhys ? (PHYS_FACE_TYPE_META[physDomKey] || PHYS_FACE_TYPE_META.earth) : null;
    const fashDomKey = hasFashion ? result.fashion.dominant.key : '';
    const fashDomMeta = hasFashion ? ELEMENT_META[fashDomKey] : null;
    const light = isLightTheme();
    const domColor = elemColor(domKey);
    const excess = isExcessState(result);
    const secondary = getSecondaryElement(result);
    const domScore100 = Math.round(Number(result.elements && result.elements[domKey] && result.elements[domKey].score100) || 0);
    const domConfPct = Math.round((Number(result.dominant.confidence) || 0) * 100);
    const excScore100 = Math.round(Number(result.excess && result.excess.score100) || 0);

    // Model badge
    const badge = document.getElementById('wxf-model-badge');
    if (badge) {
      badge.textContent = result.fallbackUsed ? 'Decision 1' : 'Decision 2';
      badge.title = result.fallbackUsed ? 'gemini-decision-1（フォールバック）' : (result.model || 'gemini-decision-2');
    }

    // Hero card
    const heroCard = document.getElementById('wxf-hero-card');
    if (heroCard) {
      heroCard.style.borderColor = light ? domMeta.borderLight : domMeta.borderDark;
      heroCard.style.background = light ? domMeta.softLight : domMeta.softDark;
    }
    const heroThumb = document.getElementById('wxf-hero-thumb');
    if (heroThumb) {
      updateResultPhotoUi(result);
    }
    const heroEmoji = document.getElementById('wxf-hero-emoji');
    if (heroEmoji) heroEmoji.textContent = domMeta.emoji;
    const heroTitle = document.getElementById('wxf-hero-title');
    if (heroTitle) {
      heroTitle.textContent = `${domMeta.kanji}の気が優勢`;
      heroTitle.style.color = domColor;
    }
    const heroMeta = document.getElementById('wxf-hero-meta');
    if (heroMeta) {
      const timeStr = formatShortTime(result.analyzedAt);
      const modeTag = (hasPhys && hasFashion)
        ? '総合診断（表情×人相×装い）'
        : (hasPhys ? '総合診断（表情×人相）' : '表情分析');
      heroMeta.textContent = `${modeTag} · ${domMeta.mode} · 強度 ${domScore100}%${domConfPct > 0 ? ` · 確信度 ${domConfPct}%` : ''}${timeStr ? ` · ${timeStr}` : ''}`;
    }
    const statePill = document.getElementById('wxf-state-pill');
    if (statePill) {
      statePill.setAttribute('data-state', excess ? 'excess' : 'balanced');
      statePill.textContent = excess ? '強すぎ・滞りサイン' : '調和・活きている状態';
    }
    const heroDesc = document.getElementById('wxf-hero-desc');
    if (heroDesc) {
      const parts = [excess ? domMeta.excess : `サイン: ${domMeta.signs}`];
      if (secondary) {
        const sMeta = ELEMENT_META[secondary.key];
        parts.push(`（${domMeta.kanji}＋${sMeta.kanji}の複合傾向: ${sMeta.kanji} ${secondary.score100}%）`);
      }
      heroDesc.textContent = parts.join(' ');
    }

    // Synergy box (expression × physiognomy × fashion)
    const synergyBox = document.getElementById('wxf-synergy-box');
    const synergyChips = document.getElementById('wxf-synergy-chips');
    const synergyText = document.getElementById('wxf-synergy-text');
    const weakestForSyn = getWeakestElement(result);
    if (synergyBox) {
      if (hasPhys && physDomMeta && physTypeInfo) {
        const syn = getExpressionPhysiognomySynergy(exprDomKey, physDomKey);
        synergyBox.classList.remove('hidden');
        if (synergyChips) {
          const chips = [
            `<span class="wxf-synergy-chip" style="color:${elemColor(exprDomKey)}">🎭 今の表情: ${exprDomMeta.emoji}${exprDomMeta.kanji}</span>`,
            `<span class="wxf-synergy-chip" style="color:${elemColor(physDomKey)}">🪪 人相本質: ${physDomMeta.emoji}${esc(physTypeInfo.title)}</span>`
          ];
          if (hasFashion && fashDomMeta) {
            chips.push(`<span class="wxf-synergy-chip" style="color:${elemColor(fashDomKey)}">👔 装い: ${fashDomMeta.emoji}${fashDomMeta.kanji}</span>`);
          }
          if (syn) {
            chips.push(`<span class="wxf-synergy-badge" data-tone="${syn.tone}">${esc(syn.badge)}</span>`);
          }
          synergyChips.innerHTML = chips.join('');
        }
        if (synergyText) {
          let txt = syn ? syn.text : '';
          if (hasFashion && fashDomMeta && (fashDomKey === domMeta.balanceTarget || (weakestForSyn && fashDomKey === weakestForSyn.key))) {
            txt += ` 装いの「${fashDomMeta.kanji}」が顔まわりのバランスを上手に補っています。`;
          }
          synergyText.textContent = txt;
        }
      } else {
        synergyBox.classList.add('hidden');
      }
    }

    // Dominant-element advice card (always reset to collapsed for each rendered result)
    toggleWuxingFaceAdvice(false);
    const adviceHeading = document.getElementById('wxf-advice-heading');
    if (adviceHeading) {
      adviceHeading.textContent = `🧭 ${domMeta.kanji}が優勢な時の見るべきポイント`;
    }
    const advicePill = document.getElementById('wxf-advice-pill');
    if (advicePill) {
      advicePill.textContent = `${domMeta.emoji} ${domMeta.kanji} ${domScore100}%`;
      advicePill.style.color = domColor;
      advicePill.style.borderColor = light ? domMeta.borderLight : domMeta.borderDark;
      advicePill.style.background = light ? domMeta.softLight : domMeta.softDark;
    }
    const adviceAlert = document.getElementById('wxf-advice-alert');
    if (adviceAlert) {
      if (excess) {
        adviceAlert.textContent = domMeta.excessAlert;
        adviceAlert.classList.remove('hidden');
      } else {
        adviceAlert.textContent = '';
        adviceAlert.classList.add('hidden');
      }
    }
    const cautionLabel = document.getElementById('wxf-advice-caution-label');
    if (cautionLabel) {
      cautionLabel.textContent = `⚠️ ${domMeta.kanji}が優勢な時の注意点`;
    }
    const cautionList = document.getElementById('wxf-advice-caution-list');
    if (cautionList) {
      cautionList.innerHTML = (domMeta.cautions || []).map((item) => `<li>${esc(item)}</li>`).join('');
    }
    const balanceLabel = document.getElementById('wxf-advice-balance-label');
    if (balanceLabel) {
      balanceLabel.textContent = `⚖️ バランスの取り方（${domMeta.balanceBadge}）`;
    }
    const balanceList = document.getElementById('wxf-advice-balance-list');
    if (balanceList) {
      balanceList.innerHTML = (domMeta.balanceActions || []).map((item) => `<li>${esc(item)}</li>`).join('');
    }
    const weakLabel = document.getElementById('wxf-advice-weak-label');
    const weakText = document.getElementById('wxf-advice-weak-text');
    const weakest = getWeakestElement(result);
    if (weakest && (domScore100 - weakest.score100) >= 12 && ELEMENT_META[weakest.key]) {
      const weakMeta = ELEMENT_META[weakest.key];
      if (weakLabel) {
        weakLabel.textContent = `💡 今回いちばん控えめな気：${weakMeta.emoji} ${weakMeta.kanji}（${weakest.score100}%）`;
      }
      if (weakText) {
        weakText.textContent = weakMeta.boostWhenLow;
      }
    } else {
      if (weakLabel) {
        weakLabel.textContent = '💡 全体のバランス傾向';
      }
      if (weakText) {
        weakText.textContent = `5つの気の差が小さく比較的フラットです。優勢な「${domMeta.kanji}」の良さを活かしつつ、上の注意点だけ軽く意識しておくと安定します。`;
      }
    }
    const advicePhysBlock = document.getElementById('wxf-advice-phys-block');
    const advicePhysLabel = document.getElementById('wxf-advice-phys-label');
    const advicePhysText = document.getElementById('wxf-advice-phys-text');
    if (advicePhysBlock) {
      if (hasPhys && physTypeInfo) {
        const syn = getExpressionPhysiognomySynergy(exprDomKey, physDomKey);
        advicePhysBlock.classList.remove('hidden');
        if (advicePhysLabel) {
          advicePhysLabel.textContent = `🪪 ${physTypeInfo.title} × 今の表情（${exprDomMeta.kanji}）の活かし方`;
        }
        if (advicePhysText) {
          advicePhysText.textContent = `${syn ? syn.text + ' ' : ''}${physTypeInfo.harmonyTip}`;
        }
      } else {
        advicePhysBlock.classList.add('hidden');
      }
    }

    const adviceFashionBlock = document.getElementById('wxf-advice-fashion-block');
    const adviceFashionLabel = document.getElementById('wxf-advice-fashion-label');
    const adviceFashionText = document.getElementById('wxf-advice-fashion-text');
    if (adviceFashionBlock) {
      const targetKey = (weakest && (domScore100 - weakest.score100) >= 12 && FASHION_ELEMENT_META[weakest.key])
        ? weakest.key
        : (FASHION_ELEMENT_META[domMeta.balanceTarget] ? domMeta.balanceTarget : 'fire');
      const targetMeta = ELEMENT_META[targetKey];
      const targetFash = FASHION_ELEMENT_META[targetKey];
      if (targetMeta && targetFash) {
        adviceFashionBlock.classList.remove('hidden');
        if (adviceFashionLabel) {
          adviceFashionLabel.textContent = `👔 バランスを整える顔まわり提案（${targetMeta.emoji} ${targetMeta.kanji}を足す）`;
        }
        if (adviceFashionText) {
          adviceFashionText.textContent = targetFash.suggestWhenNeeded;
        }
      } else {
        adviceFashionBlock.classList.add('hidden');
      }
    }

    // Reverse expression balancing card (based on current expression element)
    const resetBadge = document.getElementById('wxf-reset-badge');
    const resetTitle = document.getElementById('wxf-reset-title');
    const resetTip = document.getElementById('wxf-reset-tip');
    const resetCard = document.getElementById('wxf-reset-card');
    if (resetCard) resetCard.setAttribute('data-state', excess ? 'excess' : 'balanced');
    if (resetBadge) {
      resetBadge.textContent = excess
        ? `おすすめ調整（表情${exprDomMeta.kanji}）: ${exprDomMeta.balanceBadge}`
        : `滞り度 ${excScore100}% · キープのコツ`;
    }
    if (resetTitle) {
      resetTitle.textContent = excess ? exprDomMeta.resetTitle : `${exprDomMeta.emoji} ${exprDomMeta.kanji}の良さを活かしつつ軽やかに`;
    }
    if (resetTip) {
      const tipBase = excess ? exprDomMeta.resetTip : exprDomMeta.balancedTip;
      const excNote = (excess && excScore100 >= 65)
        ? ' 全体に力みや疲労サインが強めなので、まずは深い呼気と一緒に肩・顎・眉間を同時に緩めてください。'
        : '';
      resetTip.textContent = tipBase + excNote;
    }

    // Balance section (radar + tabs + bars)
    renderBalanceSection(result);

    // Physiognomy card
    renderPhysiognomySection(result);

    // Face-area fashion card
    renderFashionSection(result);

    // Detected facial cues
    const cuesEl = document.getElementById('wxf-cues');
    if (cuesEl) {
      const cues = result.cues || {};
      const detected = CUE_META
        .map((cm) => {
          const p = Number(cues[cm.key] && cues[cm.key].probability);
          return { ...cm, prob: Number.isFinite(p) ? p : 0 };
        })
        .filter((x) => x.prob >= 0.4)
        .sort((a, b) => b.prob - a.prob);

      if (detected.length) {
        cuesEl.innerHTML = detected.map((x) => {
          const meta = ELEMENT_META[x.element];
          const col = elemColor(x.element);
          const pct = Math.round(x.prob * 100);
          return `<span class="wxf-cue-chip" style="border-color:${light ? meta.borderLight : meta.borderDark};color:${col};background:${light ? meta.softLight : meta.softDark}">
            <span>${meta.kanji}</span>
            <span>${esc(x.label)}</span>
            <span class="wxf-cue-pct">${pct}%</span>
          </span>`;
        }).join('');
      } else {
        cuesEl.innerHTML = `<span class="wxf-cue-empty">強い偏りのある表情サインは少なめ（ニュートラル寄り）です</span>`;
      }
    }

    // Reset save button label
    const saveBtn = document.getElementById('wxf-save-inbox-btn');
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = '📥 結果をINBOXにメモ';
    }
  }

  function updateResultPhotoUi(result) {
    const heroThumb = document.getElementById('wxf-hero-thumb');
    const bar = document.getElementById('wxf-photo-bar');
    const statusEl = document.getElementById('wxf-photo-status');
    const zoomBtn = document.getElementById('wxf-photo-zoom-btn');
    const saveBtn = document.getElementById('wxf-photo-save-btn');
    const delBtn = document.getElementById('wxf-photo-delete-btn');
    if (!result || !result.id) {
      if (heroThumb) {
        heroThumb.removeAttribute('src');
        heroThumb.classList.add('hidden');
      }
      if (bar) bar.classList.add('hidden');
      return;
    }

    const reqSeq = ++wxfHeroPhotoReqSeq;
    const entryId = result.id;
    const localData = wxfLocalPhotoDataByEntryId.get(entryId) || '';
    const photoKey = result.photoKey || '';
    const cachedRemote = photoKey ? (wxfPhotoObjectUrlMap.get(photoKey) || '') : '';
    const uploadState = wxfPhotoUploadState.get(entryId) || '';
    const immediateUrl = localData || cachedRemote;

    const showThumb = (url) => {
      if (!heroThumb) return;
      if (url) {
        heroThumb.src = url;
        heroThumb.classList.remove('hidden');
      } else {
        heroThumb.removeAttribute('src');
        heroThumb.classList.add('hidden');
      }
    };

    const setBtns = ({ zoom, save, saveText, saveDisabled, del }) => {
      if (zoomBtn) zoomBtn.classList.toggle('hidden', !zoom);
      if (saveBtn) {
        saveBtn.classList.toggle('hidden', !save);
        if (saveText) saveBtn.textContent = saveText;
        saveBtn.disabled = !!saveDisabled;
      }
      if (delBtn) delBtn.classList.toggle('hidden', !del);
    };

    if (uploadState === 'uploading') {
      showThumb(immediateUrl);
      if (bar) bar.classList.remove('hidden');
      if (statusEl) statusEl.textContent = '☁️ 顔写真をサーバーに保存中…';
      setBtns({ zoom: !!immediateUrl, save: false, del: false });
      return;
    }

    if (photoKey) {
      showThumb(immediateUrl);
      if (bar) bar.classList.remove('hidden');
      if (statusEl) {
        statusEl.textContent = immediateUrl
          ? '🔒 サーバー保存済み（タップで拡大）'
          : '🔒 サーバー保存済み（読み込み中…）';
      }
      setBtns({ zoom: true, save: false, del: true });
      if (!immediateUrl) {
        loadWuxingPhotoObjectUrl(photoKey).then((objUrl) => {
          if (reqSeq !== wxfHeroPhotoReqSeq) return;
          if (!wxfCurrentResult || wxfCurrentResult.id !== entryId) return;
          if (objUrl) {
            showThumb(objUrl);
            if (statusEl) statusEl.textContent = '🔒 サーバー保存済み（タップで拡大）';
          } else {
            if (statusEl) statusEl.textContent = '⚠️ 写真を読み込めませんでした';
          }
        });
      }
      return;
    }

    if (localData) {
      showThumb(localData);
      if (bar) bar.classList.remove('hidden');
      if (uploadState === 'error') {
        if (statusEl) statusEl.textContent = '⚠️ 写真のサーバー保存に失敗';
        setBtns({ zoom: true, save: true, saveText: '↻ 再試行', saveDisabled: false, del: false });
      } else {
        if (statusEl) statusEl.textContent = '未保存（この画面を閉じると消えます）';
        setBtns({ zoom: true, save: true, saveText: '☁️ 写真を保存', saveDisabled: false, del: false });
      }
      return;
    }

    showThumb('');
    if (bar) bar.classList.add('hidden');
  }

  function renderHistory() {
    const card = document.getElementById('wxf-history-card');
    const listEl = document.getElementById('wxf-history-list');
    if (!card || !listEl) return;
    const list = loadHistory();
    const clearBtn = document.getElementById('wxf-history-clear-btn');
    if (!list.length) {
      listEl.innerHTML = `<p class="wxf-history-empty">まだ分析履歴はありません</p>`;
      if (clearBtn) clearBtn.classList.add('hidden');
      return;
    }
    if (clearBtn) clearBtn.classList.remove('hidden');

    const pendingThumbs = [];
    listEl.innerHTML = list.map((item) => {
      const meta = ELEMENT_META[item.dominant.key] || ELEMENT_META.earth;
      const col = elemColor(meta.key);
      const score100 = Math.round(Number(item.elements && item.elements[meta.key] && item.elements[meta.key].score100) || 0);
      const excess = isExcessState(item);
      const isSel = wxfCurrentResult && wxfCurrentResult.id && wxfCurrentResult.id === item.id;
      const ftKey = item.physiognomy && item.physiognomy.faceType && item.physiognomy.faceType.key;
      const ftTitle = ftKey && PHYS_FACE_TYPE_META[ftKey] ? PHYS_FACE_TYPE_META[ftKey].title : '';
      const localUrl = wxfLocalPhotoDataByEntryId.get(item.id) || '';
      const cachedUrl = item.photoKey ? (wxfPhotoObjectUrlMap.get(item.photoKey) || '') : '';
      const thumbUrl = localUrl || cachedUrl;
      let thumbHtml = '';
      if (thumbUrl) {
        thumbHtml = `<span class="wxf-history-thumb-wrap" role="button" tabindex="0" title="写真を拡大" onclick="openWuxingFacePhotoById('${esc(item.id)}', event)"><img class="wxf-history-thumb" src="${esc(thumbUrl)}" alt="表情サムネイル"></span>`;
      } else if (item.photoKey) {
        pendingThumbs.push({ id: item.id, photoKey: item.photoKey });
        thumbHtml = `<span class="wxf-history-thumb-wrap" data-wxf-thumb-key="${esc(item.photoKey)}" role="button" tabindex="0" title="写真を拡大" onclick="openWuxingFacePhotoById('${esc(item.id)}', event)">📷</span>`;
      }
      return `<div class="wxf-history-item">
        <button type="button" class="wxf-history-row${isSel ? ' is-selected' : ''}" onclick="selectWuxingFaceHistoryItem('${esc(item.id)}')">
          ${thumbHtml}
          <span class="wxf-history-elem" style="color:${col}">${meta.emoji} ${meta.kanji}</span>
          <span class="wxf-history-mid">
            <span class="wxf-history-mode">${esc(meta.mode)}</span>
            <span class="wxf-history-time">${esc(formatShortTime(item.analyzedAt))} · 強度${score100}%${ftTitle ? ` · ${esc(ftTitle)}` : ''}${excess ? ' · 滞り気味' : ''}${item.photoKey ? ' · 📷' : ''}</span>
          </span>
          <span class="wxf-history-arrow" aria-hidden="true">›</span>
        </button>
        <button type="button" class="wxf-history-del-btn" aria-label="この履歴を削除" title="この履歴を削除" onclick="deleteWuxingFaceHistoryItem('${esc(item.id)}', event)">×</button>
      </div>`;
    }).join('');

    if (pendingThumbs.length) {
      pendingThumbs.slice(0, 12).forEach(({ photoKey }) => {
        loadWuxingPhotoObjectUrl(photoKey).then((objUrl) => {
          if (!objUrl) return;
          const nodes = listEl.querySelectorAll('.wxf-history-thumb-wrap[data-wxf-thumb-key]');
          nodes.forEach((node) => {
            if (node.getAttribute('data-wxf-thumb-key') === photoKey) {
              node.removeAttribute('data-wxf-thumb-key');
              node.innerHTML = `<img class="wxf-history-thumb" src="${esc(objUrl)}" alt="表情サムネイル">`;
            }
          });
        });
      });
    }
  }

  function stopWuxingFaceCamera(opts) {
    opts = opts || {};
    wxfCameraSeq++;
    wxfCameraRunning = false;
    if (wxfStream) {
      try {
        wxfStream.getTracks().forEach((t) => t.stop());
      } catch (_) { }
      wxfStream = null;
    }
    const video = document.getElementById('wxf-video');
    if (video) {
      try { video.srcObject = null; } catch (_) { }
    }
    const captureBtn = document.getElementById('wxf-capture-btn');
    if (captureBtn) captureBtn.disabled = true;
    if (!opts.keepPreview) {
      setPreviewImage('');
    }
    if (!opts.silent) {
      setStatus('カメラ停止中');
    }
  }

  async function startWuxingFaceCamera() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setStatus('このブラウザはカメラ直接起動に非対応です。「写真・端末カメラ」を使ってください');
      return;
    }
    const seq = ++wxfCameraSeq;
    if (wxfStream) {
      try { wxfStream.getTracks().forEach((t) => t.stop()); } catch (_) { }
      wxfStream = null;
    }
    wxfCameraRunning = false;
    setPreviewImage('');
    setStatus('カメラを起動しています…');
    updateMirrorState();

    const captureBtn = document.getElementById('wxf-capture-btn');
    if (captureBtn) captureBtn.disabled = true;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: wxfFacingMode },
          width: { ideal: 960 },
          height: { ideal: 960 }
        }
      });
      if (seq !== wxfCameraSeq || !isTabActive()) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) { }
        return;
      }
      wxfStream = stream;
      const video = document.getElementById('wxf-video');
      if (!video) {
        try { stream.getTracks().forEach((t) => t.stop()); } catch (_) { }
        wxfStream = null;
        return;
      }
      video.srcObject = stream;
      await video.play().catch(() => { });
      if (seq !== wxfCameraSeq || !isTabActive()) {
        stopWuxingFaceCamera({ silent: true });
        return;
      }
      wxfCameraRunning = true;
      updateMirrorState();
      if (captureBtn) captureBtn.disabled = wxfBusy;
      setStatus('枠に顔を合わせて撮影してください');
    } catch (e) {
      if (seq !== wxfCameraSeq) return;
      wxfCameraRunning = false;
      const name = (e && e.name) || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setStatus('カメラ権限が拒否されています。設定で許可するか「写真・端末カメラ」を使ってください');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setStatus('カメラが見つかりません。「写真・端末カメラ」から選択できます');
      } else {
        setStatus('カメラ起動に失敗しました。「写真・端末カメラ」をお試しください');
      }
    }
  }

  function switchWuxingFaceFacing() {
    if (wxfBusy) return;
    wxfFacingMode = wxfFacingMode === 'user' ? 'environment' : 'user';
    updateMirrorState();
    if (!wxfCurrentPreviewUrl) {
      startWuxingFaceCamera();
    }
  }

  function drawScaledJpeg(source, srcW, srcH) {
    if (!srcW || !srcH) return '';
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(srcW, srcH));
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(source, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  }

  async function analyzeFaceImage(dataUrl) {
    if (!dataUrl || wxfBusy) return;
    const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
    if (!m) {
      setBanner('画像データの読み込みに失敗しました。撮り直してください。', 'error');
      return;
    }
    const mimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    const b64 = m[2];

    let jwt = '';
    try {
      if (window.dumpAuth && typeof window.dumpAuth.getAccessToken === 'function') {
        jwt = await window.dumpAuth.getAccessToken();
      }
    } catch (_) {
      jwt = '';
    }
    if (!jwt) {
      setBanner('認証情報を取得できませんでした。再ログインしてからお試しください。', 'error');
      return;
    }

    setBanner('');
    setPreviewImage(dataUrl);
    setBusy(true);
    setStatus('表情・人相・装いをAI分析中…');

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => {
      try { controller.abort(); } catch (_) { }
    }, 32000) : null;

    try {
      const res = await fetch(getWorkerBaseUrl() + '/wuxing/face-analyze', {
        method: 'POST',
        signal: controller ? controller.signal : undefined,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + jwt
        },
        body: JSON.stringify({
          image: {
            data: b64,
            mimeType
          }
        })
      });
      let data = null;
      try { data = await res.json(); } catch (_) { data = null; }

      if (!res.ok || !data || !data.ok) {
        if (res.status === 401) {
          setBanner('認証の有効期限が切れました。再ログイン後にお試しください。', 'error');
        } else if (res.status === 404) {
          setBanner('分析APIがまだ反映されていません（Worker未デプロイの可能性があります）。', 'error');
        } else if (res.status === 413) {
          setBanner('画像サイズが大きすぎます。撮り直してください。', 'error');
        } else {
          setBanner('表情分析に失敗しました。時間をおいてもう一度お試しください。', 'error');
        }
        setStatus('分析に失敗しました。「撮り直す」で再撮影できます');
        return;
      }

      if (data.faceVisible && data.faceVisible.visible === false) {
        setBanner('顔がはっきり写っていないようです。明るい場所で正面から撮り直してください。', 'warn');
        setStatus('顔が検出できませんでした。もう一度撮影してください');
        return;
      }

      // 結果が出た後はバッテリー節約のためカメラ停止
      stopWuxingFaceCamera({ silent: true, keepPreview: true });
      const { entry, evictedPhotoKeys } = pushHistory(data);
      cacheLocalPhotoData(entry.id, dataUrl);
      if (evictedPhotoKeys.length) {
        deleteWuxingPhotosFromServer(evictedPhotoKeys);
      }
      renderResult(entry, { fromHistory: false });
      renderHistory();
      updateHomeWuxingFaceBadge();

      if (isAutoSavePhotoEnabled()) {
        uploadAndAttachPhoto(entry.id, dataUrl);
      } else {
        queueWuxingFaceHistorySync();
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        setBanner('通信がタイムアウトしました。もう一度お試しください。', 'error');
      } else {
        setBanner('通信エラーが発生しました。接続状態を確認してください。', 'error');
      }
      setStatus('分析できませんでした。もう一度お試しください');
    } finally {
      if (timer) clearTimeout(timer);
      setBusy(false);
    }
  }

  async function captureWuxingFacePhoto() {
    if (wxfBusy) return;
    const video = document.getElementById('wxf-video');
    if (!video || !wxfCameraRunning || !video.videoWidth || !video.videoHeight) {
      setBanner('カメラ映像の準備中です。少し待ってから撮影してください。', 'warn');
      return;
    }
    const dataUrl = drawScaledJpeg(video, video.videoWidth, video.videoHeight);
    if (!dataUrl) {
      setBanner('撮影画像の変換に失敗しました。', 'error');
      return;
    }
    await analyzeFaceImage(dataUrl);
  }

  function handleWuxingFaceFileInput(inputEl) {
    const file = inputEl && inputEl.files && inputEl.files[0];
    if (inputEl) inputEl.value = '';
    if (!file || wxfBusy) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const dataUrl = drawScaledJpeg(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (!dataUrl) {
          setBanner('画像の変換に失敗しました。別の写真をお試しください。', 'error');
          return;
        }
        const camSection = document.getElementById('wxf-camera-section');
        const resSection = document.getElementById('wxf-result-section');
        if (camSection) camSection.classList.remove('hidden');
        if (resSection) resSection.classList.add('hidden');
        analyzeFaceImage(dataUrl);
      };
      img.onerror = () => {
        setBanner('画像を読み込めませんでした。JPEG・PNG形式をお試しください。', 'error');
      };
      img.src = String(reader.result || '');
    };
    reader.onerror = () => {
      setBanner('ファイルの読み込みに失敗しました。', 'error');
    };
    reader.readAsDataURL(file);
  }

  function retakeWuxingFace() {
    if (wxfBusy) return;
    setBanner('');
    setPreviewImage('');
    const camSection = document.getElementById('wxf-camera-section');
    const resSection = document.getElementById('wxf-result-section');
    if (resSection) resSection.classList.add('hidden');
    if (camSection) camSection.classList.remove('hidden');
    startWuxingFaceCamera();
  }

  function selectWuxingFaceHistoryItem(id) {
    if (wxfBusy) return;
    const item = loadHistory().find((x) => x.id === id);
    if (!item) return;
    stopWuxingFaceCamera({ silent: true, keepPreview: false });
    setBanner('');
    renderResult(item, { fromHistory: true });
    renderHistory();
    const wrap = document.getElementById('wuxing-face-mode');
    if (wrap) wrap.scrollTop = 0;
  }

  async function uploadAndAttachPhoto(entryId, dataUrl) {
    if (!entryId || !dataUrl) return;
    if (wxfPhotoUploadState.get(entryId) === 'uploading') return;
    wxfPhotoUploadState.set(entryId, 'uploading');
    if (wxfCurrentResult && wxfCurrentResult.id === entryId) {
      updateResultPhotoUi(wxfCurrentResult);
    }

    try {
      const { photoKey } = await uploadWuxingPhotoToServer(dataUrl, false);
      const blob = dataUrlToBlob(dataUrl);
      if (blob) {
        const objUrl = URL.createObjectURL(blob);
        const prev = wxfPhotoObjectUrlMap.get(photoKey);
        if (prev && prev !== objUrl) {
          try { URL.revokeObjectURL(prev); } catch (_) { }
        }
        wxfPhotoObjectUrlMap.set(photoKey, objUrl);
      }

      const photoSavedAt = new Date().toISOString();
      const list = loadHistory();
      const idx = list.findIndex((x) => x.id === entryId);
      if (idx === -1) {
        // アップロード中に履歴から削除された場合はサーバー側も即削除する
        wxfPhotoUploadState.delete(entryId);
        deleteWuxingPhotosFromServer([photoKey]);
        return;
      }
      const updated = { ...list[idx], photoKey, photoSavedAt };
      const next = list.slice();
      next[idx] = updated;
      saveHistory(next);
      wxfPhotoUploadState.set(entryId, 'saved');
      if (wxfCurrentResult && wxfCurrentResult.id === entryId) {
        wxfCurrentResult = updated;
        updateResultPhotoUi(updated);
      }
      renderHistory();
      queueWuxingFaceHistorySync();
    } catch (_) {
      wxfPhotoUploadState.set(entryId, 'error');
      if (wxfCurrentResult && wxfCurrentResult.id === entryId) {
        updateResultPhotoUi(wxfCurrentResult);
      }
      queueWuxingFaceHistorySync();
    }
  }

  async function saveCurrentWuxingFacePhoto() {
    if (!wxfCurrentResult || !wxfCurrentResult.id) return;
    const dataUrl = wxfLocalPhotoDataByEntryId.get(wxfCurrentResult.id) || '';
    if (!dataUrl) {
      setBanner('この結果の元画像がメモリにないため保存できません。', 'warn');
      return;
    }
    setBanner('');
    await uploadAndAttachPhoto(wxfCurrentResult.id, dataUrl);
  }

  async function openWuxingFacePhotoById(id, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    const item = (wxfCurrentResult && wxfCurrentResult.id === id)
      ? wxfCurrentResult
      : loadHistory().find((x) => x.id === id);
    if (!item) return;
    let url = wxfLocalPhotoDataByEntryId.get(item.id) || '';
    if (!url && item.photoKey) {
      url = await loadWuxingPhotoObjectUrl(item.photoKey);
    }
    if (!url) {
      setBanner('写真を読み込めませんでした。通信状態を確認してください。', 'warn');
      return;
    }
    if (typeof window.openDumpImageModal === 'function') {
      window.openDumpImageModal(url);
    }
  }

  async function openWuxingFaceHeroPhoto() {
    if (!wxfCurrentResult || !wxfCurrentResult.id) return;
    await openWuxingFacePhotoById(wxfCurrentResult.id);
  }

  function deleteCurrentWuxingFacePhoto() {
    if (!wxfCurrentResult || !wxfCurrentResult.id || !wxfCurrentResult.photoKey) return;
    if (typeof confirm === 'function' && !confirm('この分析の顔写真のみをサーバーから削除しますか？（スコア履歴は残ります）')) return;
    const entryId = wxfCurrentResult.id;
    const photoKey = wxfCurrentResult.photoKey;
    const list = loadHistory();
    const idx = list.findIndex((x) => x.id === entryId);
    if (idx !== -1) {
      const updated = { ...list[idx] };
      delete updated.photoKey;
      delete updated.photoSavedAt;
      const next = list.slice();
      next[idx] = updated;
      saveHistory(next);
      wxfCurrentResult = updated;
    }
    wxfPhotoUploadState.delete(entryId);
    wxfLocalPhotoDataByEntryId.delete(entryId);
    deleteWuxingPhotosFromServer([photoKey]);
    updateResultPhotoUi(wxfCurrentResult);
    renderHistory();
    queueWuxingFaceHistorySync();
  }

  function deleteWuxingFaceHistoryItem(id, ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (wxfBusy || !id) return;
    const list = loadHistory();
    const target = list.find((x) => x.id === id);
    if (!target) return;
    const msg = target.photoKey
      ? 'この分析履歴とサーバー保存された顔写真を削除しますか？'
      : 'この分析履歴を削除しますか？';
    if (typeof confirm === 'function' && !confirm(msg)) return;

    const next = list.filter((x) => x.id !== id);
    const meta = loadHistoryMeta();
    const deletedIds = trimDeletedIds({ ...(meta.deletedIds || {}), [id]: Date.now() });
    saveHistory(next, { updatedAt: new Date().toISOString(), clearedAt: meta.clearedAt, deletedIds });
    wxfLocalPhotoDataByEntryId.delete(id);
    wxfPhotoUploadState.delete(id);
    if (target.photoKey) {
      deleteWuxingPhotosFromServer([target.photoKey]);
    }
    if (wxfCurrentResult && wxfCurrentResult.id === id) {
      wxfCurrentResult = null;
      const resSection = document.getElementById('wxf-result-section');
      const camSection = document.getElementById('wxf-camera-section');
      if (resSection) resSection.classList.add('hidden');
      if (camSection) camSection.classList.remove('hidden');
      startWuxingFaceCamera();
    }
    renderHistory();
    updateHomeWuxingFaceBadge();
    queueWuxingFaceHistorySync();
  }

  function clearWuxingFaceHistory() {
    if (wxfBusy) return;
    if (typeof confirm === 'function' && !confirm('表情・五行分析の履歴を、サーバー保存された顔写真も含めすべて削除しますか？')) return;
    const allKeys = loadHistory().map((x) => x.photoKey).filter(Boolean);
    const clearedAt = Date.now();
    saveHistory([], { updatedAt: new Date().toISOString(), clearedAt, deletedIds: {} });
    wxfLocalPhotoDataByEntryId.clear();
    wxfPhotoUploadState.clear();
    if (allKeys.length) {
      deleteWuxingPhotosFromServer(allKeys);
    }
    if (wxfCurrentResult) {
      wxfCurrentResult = null;
      const resSection = document.getElementById('wxf-result-section');
      const camSection = document.getElementById('wxf-camera-section');
      if (resSection) resSection.classList.add('hidden');
      if (camSection) camSection.classList.remove('hidden');
    }
    renderHistory();
    updateHomeWuxingFaceBadge();
    queueWuxingFaceHistorySync();
  }

  function buildInboxMemoText(result) {
    const domMeta = ELEMENT_META[result.dominant.key] || ELEMENT_META.earth;
    const dt = new Date(result.analyzedAt || Date.now());
    const dateStr = `${dt.getFullYear()}/${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    const excess = isExcessState(result);
    const hasPhys = !!(result.physiognomy && result.physiognomy.faceType && ELEMENT_META[result.physiognomy.faceType.key]);
    const hasFashion = !!(result.fashion && result.fashion.visible && result.fashion.dominant && ELEMENT_META[result.fashion.dominant.key]);
    const exprDomKey = (result.expression && result.expression.dominant && ELEMENT_META[result.expression.dominant.key])
      ? result.expression.dominant.key
      : result.dominant.key;
    const exprDomMeta = ELEMENT_META[exprDomKey];
    const scoreLine = ELEMENT_ORDER.map((k) => {
      const m = ELEMENT_META[k];
      const pct = Math.round(Number(result.elements && result.elements[k] && result.elements[k].score100) || 0);
      return `${m.kanji}:${pct}%`;
    }).join(' / ');
    const cues = CUE_META
      .map((cm) => ({ label: cm.label, p: Number(result.cues && result.cues[cm.key] && result.cues[cm.key].probability) || 0 }))
      .filter((x) => x.p >= 0.45)
      .sort((a, b) => b.p - a.p)
      .map((x) => x.label);

    const lines = [
      `【AI顔診断（表情・人相・装い）】${dateStr}`,
      `総合優勢: ${domMeta.emoji}${domMeta.kanji}（${domMeta.mode}） / ${excess ? '強すぎ・滞りサイン' : '調和状態'}`,
      `バランス: ${scoreLine}`
    ];
    if (hasPhys) {
      const physKey = result.physiognomy.faceType.key;
      const physMeta = ELEMENT_META[physKey];
      const pInfo = PHYS_FACE_TYPE_META[physKey] || PHYS_FACE_TYPE_META.earth;
      const sKey = result.physiognomy.santei && SANTEI_META[result.physiognomy.santei.key] ? result.physiognomy.santei.key : 'balanced';
      const sInfo = SANTEI_META[sKey];
      const syn = getExpressionPhysiognomySynergy(exprDomKey, physKey);
      lines.push(`表情×人相: ${exprDomMeta.emoji}${exprDomMeta.kanji} × ${physMeta.emoji}${pInfo.title}${syn ? `（${syn.badge}）` : ''}`);
      lines.push(`三停バランス: ${sInfo.label}（${sInfo.short}）`);
      const pFeats = result.physiognomy.features || {};
      const physLabels = PHYS_FEATURE_META
        .map((fm) => ({ label: fm.label, p: Number(pFeats[fm.key] && pFeats[fm.key].probability) || 0 }))
        .filter((x) => x.p >= 0.45)
        .sort((a, b) => b.p - a.p)
        .map((x) => x.label);
      if (physLabels.length) lines.push(`人相サイン: ${physLabels.join('、')}`);
    }
    if (hasFashion) {
      const fKey = result.fashion.dominant.key;
      const fMeta = ELEMENT_META[fKey];
      const fInfo = FASHION_ELEMENT_META[fKey] || FASHION_ELEMENT_META.earth;
      const stKey = result.fashion.style && FASHION_STYLE_META[result.fashion.style.key] ? result.fashion.style.key : 'casual';
      const stInfo = FASHION_STYLE_META[stKey];
      const hPct = Math.round(Number(result.fashion.harmony && result.fashion.harmony.score100) || 0);
      lines.push(`装い: ${fMeta.emoji}${fInfo.title}（${stInfo.label}・調和度${hPct}%）`);
      const fCues = result.fashion.cues || {};
      const fLabels = FASHION_CUE_META
        .map((cm) => ({ label: cm.label, p: Number(fCues[cm.key] && fCues[cm.key].probability) || 0 }))
        .filter((x) => x.p >= 0.45)
        .sort((a, b) => b.p - a.p)
        .map((x) => x.label);
      if (fLabels.length) lines.push(`装いサイン: ${fLabels.join('、')}`);
    }
    if (cues.length) lines.push(`表情サイン: ${cues.join('、')}`);
    if (domMeta.cautions && domMeta.cautions[0]) lines.push(`注意点: ${domMeta.cautions[0]}`);
    lines.push(`整えるコツ: ${excess ? exprDomMeta.resetTitle : exprDomMeta.balancedTip}`);
    return lines.join('\n');
  }

  function saveWuxingFaceToInbox() {
    if (!wxfCurrentResult) return;
    const btn = document.getElementById('wxf-save-inbox-btn');
    const text = buildInboxMemoText(wxfCurrentResult);
    if (!text) return;

    try {
      if (typeof appendLocalInputHistory === 'function') {
        appendLocalInputHistory([text], 'INBOX', '未整理');
      }
      if (typeof rememberDumpedItems === 'function' && typeof makeTempId === 'function') {
        rememberDumpedItems([{
          id: makeTempId(),
          content: text,
          timestamp: new Date().toISOString(),
          folder: '📥 INBOX',
          file: '未整理',
          isInbox: true,
          _pending: true
        }]);
      }
      if (typeof bumpBadgeOptimistic === 'function') bumpBadgeOptimistic(1);
      const historyId = typeof logOperation === 'function'
        ? logOperation('ADD', '表情・五行分析から 1件を INBOX に追加', { folder: 'INBOX', file: '未整理', contents: [text] })
        : '';
      if (typeof addPendingInboxWrite === 'function' && typeof enqueueInboxWrite === 'function') {
        const dumpJob = {
          id: makePendingWriteId(),
          type: 'dump_add',
          addedChunks: [text],
          replaceDupChunks: [],
          destFolder: 'INBOX',
          destFile: '未整理',
          isInboxDest: true,
          directFolder: '',
          historyId,
          pendingReplaceId: ''
        };
        addPendingInboxWrite(dumpJob);
        markPendingWriteQueued(dumpJob.id);
        enqueueInboxWrite(async () => {
          pendingWriteRunningIds.add(dumpJob.id);
          try {
            await executeDumpAddJob(dumpJob);
            removePendingInboxWrite(dumpJob.id);
            if (btn) btn.textContent = '✅ INBOXに保存しました';
          } catch (err) {
            if (typeof handlePendingWriteError === 'function') {
              handlePendingWriteError(dumpJob, err);
            }
            if (btn) btn.textContent = '⚠️ 端末に記録（後で自動送信）';
          } finally {
            pendingWriteRunningIds.delete(dumpJob.id);
          }
        });
      }
      if (btn) {
        btn.disabled = true;
        btn.textContent = '✅ INBOXに保存しました';
      }
    } catch (_) {
      setBanner('INBOXへの保存に失敗しました。', 'error');
    }
  }

  function initWuxingFaceTab() {
    setBanner('');
    syncAutoSaveToggleUi();
    renderHistory();
    updateHomeWuxingFaceBadge();
    const camSection = document.getElementById('wxf-camera-section');
    const resSection = document.getElementById('wxf-result-section');
    if (resSection) resSection.classList.add('hidden');
    if (camSection) camSection.classList.remove('hidden');
    setPreviewImage('');
    startWuxingFaceCamera();
    syncWuxingFaceHistory({ render: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && wxfCameraRunning) {
      stopWuxingFaceCamera({ silent: true, keepPreview: !!wxfCurrentPreviewUrl });
    }
  });

  window.initWuxingFaceTab = initWuxingFaceTab;
  window.stopWuxingFaceCamera = stopWuxingFaceCamera;
  window.startWuxingFaceCamera = startWuxingFaceCamera;
  window.switchWuxingFaceFacing = switchWuxingFaceFacing;
  window.captureWuxingFacePhoto = captureWuxingFacePhoto;
  window.handleWuxingFaceFileInput = handleWuxingFaceFileInput;
  window.retakeWuxingFace = retakeWuxingFace;
  window.saveWuxingFaceToInbox = saveWuxingFaceToInbox;
  window.updateHomeWuxingFaceBadge = updateHomeWuxingFaceBadge;
  window.selectWuxingFaceHistoryItem = selectWuxingFaceHistoryItem;
  window.clearWuxingFaceHistory = clearWuxingFaceHistory;
  window.toggleWuxingFaceAutoSave = toggleWuxingFaceAutoSave;
  window.openWuxingFaceHeroPhoto = openWuxingFaceHeroPhoto;
  window.openWuxingFacePhotoById = openWuxingFacePhotoById;
  window.saveCurrentWuxingFacePhoto = saveCurrentWuxingFacePhoto;
  window.deleteCurrentWuxingFacePhoto = deleteCurrentWuxingFacePhoto;
  window.deleteWuxingFaceHistoryItem = deleteWuxingFaceHistoryItem;
  window.syncWuxingFaceHistory = syncWuxingFaceHistory;
  window.toggleWuxingFaceAdvice = toggleWuxingFaceAdvice;
  window.setWuxingFaceBalanceView = setWuxingFaceBalanceView;
})();
