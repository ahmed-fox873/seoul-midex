type Lang = 'ar' | 'en'

const C = {
  ar: {
    back: 'رجوع إلى اللوحة',
    eyebrow: 'الطريقة والحدود',
    title: 'كيف يُحسب المستوى، وما لا يقوله هذا الموقع',
    how: 'كيف يُحسب المستوى',
    howBody: [
      'المطر: نأخذ شبكة التوقعات من Open-Meteo (نموذج ICON/ECMWF المدمج) بمعدل ساعة، للـ24 ساعة الماضية والـ24 القادمة، على نقاط موزعة داخل كل حوض. النقاط تُختار بشبكة تكبر حتى تبلغ 30 نقطة على الأقل داخل المضلع، لأن أقل من ذلك غير مستقر في الأحواض الصغيرة أو الممتدة.',
      'التراكم: متوسط العمق بالمليمتر على تلك النقاط، لا مجموع مستطيل يحيط بالحوض ولا حجم بالمتر المكعب. المتوسط يعني أن حوضًا كبيرًا ومطره أقل لا يتفوق على حوض صغير ممطر.',
      'المستوى: عتباتنا نحن، لا معيار منشور: نصف مليمتر هادئ، 5 منخفض، 15 متوسط، 30 مرتفع. اخترناها لتفرّق بين اليوم العادي والعاصفة، ولا ندّعي أنها صادرة عن جهة رسمية.',
      'الترتيب: الأحواض تُرتّب بالتراكم تنازليًا، والقائمة واللون على الخريطة يقرآن من نفس الطلب نفسه، فلا يمكن أن يتناقضا.',
    ],
    limits: 'ما لا يقوله الموقع',
    limitBody: [
      'ليس تحذيرًا رسميًا ولا بديلًا عنه. عند الخطر اتبع جهة الأرصاد والدفاع المدني.',
      'الشبكة بدقة 9 كم تقريبًا. العاصفة الرعدية الضيقة قد لا تُرى فيها أصلًا: في 27 أكتوبر 2016 أعطت 2.8 ملم على رأس غارب في الليلة التي غرقت فيها المدينة. هذا حدّ البيانات، ونعرضه بدل أن نخفيه.',
      'التغطية خمس مدن ساحلية يحصرها حوض يصب في البحر. مدن الوادي غير مغطاة، لأن الحوض الذي يحتويها هو مجرى النيل ولا معنى له كحوض سيل.',
      'حدود الأحواض من HydroBASINS المستوى 8 بدقة 15 ثانية قوسية (نحو 500 م)، لا من مسح ميداني. المساحات قد تختلف عن الدراسات المنشورة، ولذلك نعرض الرقمين معًا حين يتوفران.',
      'زمن وصول الماء من معادلة كيربتش، معايَرة على أحواض أصغر من خمسين كيلومترًا مربعًا، ونعرض مدى ±40٪ لا رقمًا واحدًا. الاختبار الحقيقي هو إعادة تشغيل 2016 أعلاه، وهو يظهر خطأً.',
      'لا نعرض رقمًا قديمًا على أنه الحاضر: القيم المحفوظة تنتهي صلاحيتها بعد ساعتين، وبعدها نعرض حالة الخطأ صريحة.',
      'قاعدة أخذ العينات اختُبرت على حقل اصطناعي ذي قلب حاد، ولم تُختبر بعد على مطر حقيقي.',
      'الخريطة طبقتان: أمطار مرصودة بالأقمار من NASA GIBS (IMERG، كل 30 دقيقة)، ودوائر حقل التوقّع من شبكة النموذج، ولا تُقارن إحداهما بالأخرى رقمًا برقم.',
    ],
    hind: 'إعادة تشغيل 2016 بالتفصيل',
    hindBody: [
      'الغردقة: المقياس سجّل 51 ملم في 24 ساعة، والشبكة أعطت 32 ملم، أي أقل بنحو 37٪. الموقع كان سيعرض «مرتفع» عند عتبة 30 ملم، أي أنه كان سينبّه، لكن بقراءة أقل من الحقيقة.',
      'رأس غارب: الشبكة بدقة 9 كم لا ترى عاصفة رعدية بهذا الضيق. في تلك الليلة غرقت المدينة وقتل 26 شخصًا على ساحل البحر الأحمر، وغرقت مدن أخرى، واحتجز السكان موكب رئيس الوزراء، وقالت الحكومة إن المدينة كانت بلا فيضان خمسين عامًا.',
      'لا نضع حكمًا إلا حيث يوجد مصدر: الغردقة ورأس غارب. سفاجا والقصير ومرسى مطروح تُركت بلا حكم لأننا لم نتحقق من حدوث فيضان فيها.',
      'المصدر: ERA5 عبر أرشيف Open-Meteo، شبكة بنحو 9 كم، ساعات كاملة، 25–29 أكتوبر 2016. المقياس: 51 ملم في الغردقة خلال 24 ساعة يوم 27 أكتوبر، كما ورد في تقرير ECHO الصادر في 31 أكتوبر 2016 وفي سجل 2016.',
    ],
    sources: 'المصادر',
    srcBody: 'المطر الحالي والتوقعات: Open-Meteo، ساعات كاملة، UTC. الصور الساتلية: NASA GIBS، GPM IMERG كل 30 دقيقة. حدود الأححواض: HydroBASINS v1.c من HydroSHEDS. الارتفاعات: نموذج Open-Meteo. القاعدة: Esri Dark Gray، وأسماء المدن الخمس من عندنا. إعادة تشغيل 2016: ERA5 عبر أرشيف Open-Meteo، والمقياس 51 ملم في الغردقة (WMO كما ورد في ECHO، 31 أكتوبر 2016).',
  },
  en: {
    back: 'Back to the screen',
    eyebrow: 'Method and limits',
    title: 'How the level is computed, and what this site does not say',
    how: 'How the level is computed',
    howBody: [
      'Rainfall: the Open-Meteo forecast grid, hourly, for the past 24 hours and the next 24, sampled at points inside each catchment. The points come from a grid that grows until at least 30 land inside the polygon, because fewer than that is unstable for small or elongated basins.',
      'The figure: mean depth in millimetres over those points, not a sum over a bounding box and not a volume in cubic metres. A mean means a large catchment with light rain does not outrank a small one with heavy rain.',
      'The level: our own thresholds, not a published standard. 0.5 mm quiet, 5 low, 15 moderate, 30 high. We chose them to separate an ordinary day from a storm, and we do not claim any authority issues them.',
      'The order: catchments rank by accumulation, and the list and the map colour read from the same single request, so they cannot disagree.',
    ],
    limits: 'What the site does not say',
    limitBody: [
      'It is not an official warning and not a substitute for one. When it matters, follow the meteorological authority and civil defence.',
      'The grid is about 9 km wide. A narrow thunderstorm can be invisible to it: on 27 October 2016 it gave 2.8 mm over Ras Gharib on the night the town flooded. That is the limit of the data, and we show it rather than hide it.',
      'Coverage is five coastal towns whose containing basin reaches the sea. Nile-valley cities are not covered, because the polygon containing them is the Nile reach and means nothing as a wadi catchment.',
      'Basin boundaries come from HydroBASINS level 8 at 15 arc-seconds (about 500 m), not from a field survey. Areas can differ from published studies, which is why both numbers are shown where both exist.',
      'Travel time comes from the Kirpich formula, calibrated on basins under 50 km2, and we show a range of plus or minus 40 percent rather than one number. The real test is the 2016 replay above, and it shows a miss.',
      'No old number is ever shown as the present one: saved values expire after two hours, and after that the page says plainly that it could not read.',
      'The sampling rule was tested against a synthetic field with a sharp core, not yet against real rain.',
      'The map is two layers: rain observed by satellite from NASA GIBS (IMERG, every 30 minutes), and the forecast field as circles from the model grid. Neither is compared with the other number for number.',
    ],
    hind: 'The 2016 replay in full',
    hindBody: [
      'Hurghada: the gauge recorded 51 mm in 24 hours; the grid gave 32 mm, about 37 percent low. The site would still have shown "high" at the 30 mm threshold, so it would have warned, but on a reading below the truth.',
      'Ras Gharib: a 9 km grid cannot see a storm that narrow. That night the town flooded and 26 people died along the Red Sea coast, other towns flooded, residents blocked the Prime Minister\'s convoy, and the government stated the town had been flood-free for fifty years.',
      'A verdict is given only where the record supports one: Hurghada and Ras Gharib. Safaga, Quseir and Marsa Matruh are left unassessed because we did not verify a flood there.',
      'Source: ERA5 through the Open-Meteo archive, roughly 9 km grid, hourly, 25-29 October 2016. Gauge: 51 mm in 24 hours at Hurghada on 27 October 2016, as reported in the ECHO Daily Flash of 31 October 2016 and in the 2016 record.',
    ],
    sources: 'Sources',
    srcBody: 'Current rain and forecast: Open-Meteo, hourly, UTC. Satellite imagery: NASA GIBS, GPM IMERG every 30 minutes. Basin boundaries: HydroBASINS v1.c from HydroSHEDS. Elevation: the Open-Meteo elevation model. Basemap: Esri Dark Gray, with our own five town names. The 2016 replay: ERA5 through the Open-Meteo archive, against a gauge reading of 51 mm at Hurghada (WMO as reported by ECHO, 31 October 2016).',
  },
}

export default function Method({ lang }: { lang: Lang }) {
  const t = C[lang as 'ar' | 'en']
  return (
    <section className="basin">
      <a className="back" href="#">{t.back}</a>
      <p className="eyebrow">{t.eyebrow}</p>
      <h1>{t.title}</h1>
      <h3 className="meth-h">{t.how}</h3>
      {t.howBody.map((p, i) => <p key={i} className="meth-p">{p}</p>)}
      <h3 className="meth-h">{t.limits}</h3>
      {t.limitBody.map((p, i) => <p key={i} className="meth-p">{p}</p>)}
      <h3 className="meth-h">{t.hind}</h3>
      {t.hindBody.map((p, i) => <p key={i} className="meth-p">{p}</p>)}
      <h3 className="meth-h">{t.sources}</h3>
      <p className="mon-note">{t.srcBody}</p>
    </section>
  )
}
