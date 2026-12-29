import { pct1, skillCaveat, skillLine, useSkill } from './lib/skill'
import dfoRows from './data/dfo-check.json'

type Lang = 'ar' | 'en'

const C = {
  ar: {
    back: 'رجوع إلى اللوحة',
    eyebrow: 'الطريقة',
    title: 'كيف يُحسب الرقم',
    how: 'كيف يُحسب',
    howBody: [
      'المطر: شبكة التوقعات من Open-Meteo (نموذج ICON/ECMWF المدمج) بمعدل ساعة، للـ24 ساعة القادمة وحدها. كل حوض على الخريطة يُقرأ عند نقطة في مركزه، والأحواض الخمسة المفصّلة تُقرأ من 30 نقطة على الأقل داخل كل حوض، لأن أقل من ذلك غير مستقر في الأحواض الصغيرة أو الممتدة.',
      'المحافظات: الحرارة والرطوبة والرياح والمطر عند عاصمة كل محافظة، من الطلب نفسه وفي اللحظة نفسها، فلا تختلف محافظة عن أخرى في وقت القراءة.',
      'التراكم: متوسط العمق بالمليمتر على نقاط الحوض، لا مجموع مستطيل يحيط به ولا حجم بالمتر المكعب. المتوسط يعني أن حوضًا كبيرًا ومطره أقل لا يتفوق على حوض صغير ممطر.',
      'المستوى: عتباتنا نحن، لا معيار منشور: نصف مليمتر هادئ، 5 منخفض، 15 متوسط، 30 مرتفع. اخترناها لتفرّق بين اليوم العادي والعاصفة، ولا ندّعي أنها صادرة عن جهة رسمية.',
      'الترتيب: الأحواض تُرتّب بالتراكم تنازليًا، والقائمة واللون على الخريطة يقرآن من الطلب نفسه، فلا يمكن أن يتناقضا.',
    ],
    limits: 'ما ينبغي معرفته عن الأرقام',
    limitBody: [
      'الشبكة بدقة 0.25 درجة، أي نحو 28 كم عند عرض مصر: العاصفة الرعدية الضيقة قد لا تظهر فيها أصلًا، وهذا حدّ البيانات لا خطأ في الحساب.',
      'التغطية: 479 حوضًا، مرسومة كلها على الخريطة: 414 من HydroBASINS المستوى 7 و65 في سيناء رسمناها بأنفسنا. يُحسب الحوض إذا وقع أدنى نقطة فيه داخل مصر أو وقع 1٪ على الأقل من مساحته داخل مصر؛ وأربعة أحواض عابرة للحدود أُسقطت لأن أدنى نقطة فيها خارج مصر ومساحتها داخلها أقل من 1٪ (1070383470، 1070043720، 1070297160، 1070385360). الحوض العابر للحدود تذكر صفحته نسبة ما فيه داخل مصر، ولا يُسمّى باسم مصري بعيد.',
      'سيناء: HydroBASINS لا يحوي أي مضلع للجزيرة في المستوى 4 ولا 5 ولا 6 ولا 7 ولا 8 ولا 9، ستة مستويات جُرّبت، لأن الوديان الشمالية تفقد مجاريها قبل الساحل ووادي العريش أكبر غياب. لذلك هذا الفاصل فاصلنا نحن وليس فاصلًا منشورًا، ورسمنا 65 حوضًا من نموذج الارتفاع (بلاطات AWS بدقة 10، وتوجيه pysheds بعد ملء المنخفضات وحلّ السهول). الحدّ الذي نحسب داخله هو محافظتا شمال وجنوب سيناء في Natural Earth، ومساحتهما 56239 كم²، وحده الغربي هو قناة السويس، أي خط على الخريطة وقناة، لا فاصل طبيعي. يُحسب الحوض إذا وقع مصبه على خليج أو بحر، ووقع 50 كم² منه على الأقل داخل الجزيرة، ونصف مساحته على الأقل داخلها. الخمسة والستون تغطي 49479 كم² من 56239، أي 88٪. والمقارنة بالمنشور: وادي العريش عندنا 23721 كم² والمنشور نحو 23300 (1.02)، والوادي الذي يصل خليج العقبة عند نويبع عندنا 3541 كم² والمنشور لوادي وتير 3580 (0.99).',
      'والـ12٪ الباقية ليست فراغًا: 2988 كم² في أحواض أصغر من خمسين كيلومترًا مربعًا فلم تُرسم، و3711 كم² في أحواض نصف مساحتها على الأقل خارج الجزيرة فرفضها شرط المصب، و61 كم² لا تصبّ في أي خليج أو بحر. الحساب من الشبكة نفسها، لا تقدير.',
      'حدود الأحواض من HydroBASINS، لا من مسح ميداني. المساحات قد تختلف عن الدراسات المنشورة، ولذلك نعرض الرقمين معًا حين يتوفران.',
      'زمن وصول الماء من معادلة كيربتش لزمن التركيز، معايَرة على أحواض أصغر من خمسين كيلومترًا مربعًا، ولذلك نعرض مدى ±40٪ لا رقمًا واحدًا، ولا يُقرأ إلا مع مطر.',
      'لا نعرض رقمًا قديمًا على أنه الحاضر: كل قراءة تُطبع بوقتها وبعمرها، وما تجاوز نافذته يُعلَّم أنه قديم. والصفحة تطلب قراءة جديدة بنفسها بعد أول رسم، فإن رفض المزوّد بقيت قراءة الملف بوقتها ظاهرة بدل أن يفرغ المكان.',
      'قاعدة أخذ العينات اختُبرت على حقل اصطناعي ذي قلب حاد، ولم تُختبر بعد على مطر حقيقي.',
      'الخريطة طبقتان: أمطار مرصودة بالأقمار من NASA GIBS (IMERG، كل 30 دقيقة) مع وقت الإطار معروضًا، وأحواض ملوّنة بتوقّع النموذج. الاثنان لا يُقارنان رقمًا برقم.',
    ],
    accH: 'دقة التوقع، مقاسة',
    accLead: 'التوقع المسجّل هنا أُصدر قبل 24 ساعة، ويُقاس على مطر الأرشيف لا على مخرجات النموذج نفسه، فليست دائرة مغلقة.',
    accBase: 'معدل الأساس: نسبة الساعات التي سقط فيها مطر فعلاً في العينة',
    accPod: 'الإنذارات الصحيحة (POD)',
    accFar: 'الإنذارات الكاذبة (FAR)',
    accCsi: 'مؤشر النجاح (CSI)',
    accHss: 'مهارة هايدكي (HSS)',
    accSample: 'العينة',
    accCaveat: 'الأرشيف نفسه إعادة تحليل، أي نموذج لا مقياس مطر. المقياس الحقيقي الوحيد على الموقع هو إعادة حادثة الغردقة 2016 على صفحة الحوض.',
    accWhen: 'حُسبت في',
    dfoH: 'التحقق من أحداث مسجّلة',
    dfoBody: 'سبعة أحداث مصرية مسجّلة عند Dartmouth Flood Observatory تقع داخل أحواضنا المراقَبة. السجلات من نسخة Zenodo بترخيص CC BY 4.0 (DOI 10.5281/zenodo.19288171)، والموقع نفسه يعلن CC0 للسجلات؛ ومضلّعات الأحداث مأخوذة من صفحات تقارير الأحداث العامة عندهم، ولم يُعَد نشر أي بيانات خام.',
    dfoCaveat: 'المضلّعات إقليمية وتقريبية، فالتقاطع معناه إن الوادي جوّه منطقة اتسجّل إنها اتغرقت، مش إن الوادي نفسه غرق.',
    dfoDate: 'التاريخ',
    dfoBasin: 'الحوض',
    dfoShare: 'الحوض من مساحة الحدث',
    dfoRain: 'مطر ERA5 على الحوض، أقصى ٢٤ ساعة',
    dfoNote: 'مطر الحوض هو إعادة تحليل ERA5 على نقاط داخل الحوض في نافذة الحدث (يوم قبل ويومين بعد)، لا توقّع أرشيفي: أرشيف توقعاتنا لا يصل إلى هذه التواريخ. وERA5 يقلّل أمطار الصحراء الحملية، فالصفر هنا معناه «لا شيء في إعادة التحليل»، لا «لم تمطر».',
    sources: 'المصادر',
    srcBody: 'المطر الحالي والتوقعات: Open-Meteo، ساعات كاملة، UTC. الصور الساتلية: NASA GIBS، GPM IMERG كل 30 دقيقة. حدود الأحواض: HydroBASINS v1.c من HydroSHEDS، وأحواض سيناء من نموذج الارتفاع في AWS Terrain Tiles مع حدود المحافظات من Natural Earth. عواصم المحافظات: OpenStreetMap، علاقات المستوى الإداري 4 ونقطة مركز الإدارة في كل علاقة. الارتفاعات: نموذج Open-Meteo. القاعدة: Esri Dark Gray.',
  },
  en: {
    back: 'Back to the screen',
    eyebrow: 'Method',
    title: 'How the numbers are computed',
    how: 'How it is computed',
    howBody: [
      'Rainfall: the Open-Meteo forecast grid (the merged ICON/ECMWF model), hourly, for the next 24 hours only. Every basin on the map is read at one point at its centre; the five detailed basins are read from at least 30 points inside each polygon, because fewer than that is unstable for small or elongated basins.',
      'Governorates: temperature, humidity, wind and rain at each governorate capital, from the same request at the same moment, so no governorate is read at a different time from another.',
      'The figure: mean depth in millimetres over the basin points, not a sum over a bounding box and not a volume in cubic metres. A mean means a large basin with light rain does not outrank a small one with heavy rain.',
      'The level: our own thresholds, not a published standard. 0.5 mm quiet, 5 low, 15 moderate, 30 high. We chose them to separate an ordinary day from a storm, and we do not claim any authority issues them.',
      'The order: basins rank by accumulation, and the list and the map colour read from the same request, so they cannot disagree.',
    ],
    limits: 'What to know about the numbers',
    limitBody: [
      'The grid is 0.25 degrees, about 28 km at the latitude of Egypt: a narrow thunderstorm can be invisible to it. That is a limit of the data, not an error in the arithmetic.',
      'Coverage: 479 basins, all drawn on the map: 414 from HydroBASINS level 7 and 65 in Sinai delineated by us. A basin is kept when its outlet lies inside Egypt or at least 1% of its area does; four transboundary basins were dropped because their outlet is outside Egypt and less than 1% of them is inside (1070383470, 1070043720, 1070297160, 1070385360). A basin that crosses the border states how much of it is in Egypt and is not named after a distant Egyptian village.',
      'Sinai: HydroBASINS holds no polygon for the peninsula at level 4, 5, 6, 7, 8 or 9, six levels checked, because the northern wadis lose their channels before the coast and Wadi el-Arish is the largest absence. So this divide is ours and not a published one. We delineated 65 basins from the elevation model (AWS Terrain Tiles at zoom 10, routed with pysheds after filling depressions and resolving flats). The domain we count inside is the two Sinai governorates of Natural Earth admin-1, 56239 km2, whose western edge is the Suez Canal, a line on a map and a canal rather than a natural divide. A basin counts when its outlet is on the sea, at least 50 km2 of it lies inside the peninsula and at least half its catchment does. The 65 cover 49479 km2 of 56239, 88 percent. Against published figures: Wadi el-Arish 23721 km2 here against about 23300 published (1.02), and the wadi reaching the Gulf of Aqaba at Nuweiba 3541 km2 against Watir 3580 (0.99).',
      'The remaining 12 percent is not a hole: 2988 km2 sits in catchments under the 50 km2 floor so they were not drawn, 3711 km2 sits in basins whose outlet is on the sea but at least half whose area lies outside the peninsula, so the outlet rule rejected them, and 61 km2 drains to no sea cell at all. Computed from the same grid, not estimated.',
      'Basin boundaries come from HydroBASINS, not from a field survey. Areas can differ from published studies, which is why both numbers are shown where both exist.',
      'Travel time comes from the Kirpich time-of-concentration formula, calibrated on basins under 50 km2, so we show a range of plus or minus 40 percent rather than one number, and it is only read alongside rain.',
      'No old number is shown as the present one: every reading prints its own time and age, and one past its window is marked as older. The page asks the provider for a fresh reading itself after the first paint, and if the provider refuses, the file reading stays on the page with its own time rather than the block emptying.',
      'The sampling rule was tested against a synthetic field with a sharp core, not yet against real rain.',
      'The map is two layers: rain observed by satellite from NASA GIBS (IMERG, every 30 minutes) with its frame time shown, and basins coloured by the model forecast. The two are not compared number for number.',
    ],
    accH: 'Forecast accuracy, measured',
    accLead: 'The forecast scored here was issued 24 hours earlier and is scored against the archive\'s rain, not against the model output the page shows, so it is not circular.',
    accBase: 'Base rate: the share of hours in the sample that actually had rain',
    accPod: 'Probability of detection (POD)',
    accFar: 'False alarm ratio (FAR)',
    accCsi: 'Critical success index (CSI)',
    accHss: 'Heidke skill score (HSS)',
    accSample: 'Sample',
    accCaveat: 'The archive is itself a reanalysis, a model rather than a rain gauge. The one gauge-anchored check on the site is the 2016 Hurghada replay on its basin page.',
    accWhen: 'Computed',
    dfoH: 'Checked against recorded events',
    dfoBody: 'Seven Egyptian events recorded by the Dartmouth Flood Observatory fall inside our watched basins. The records come from the Zenodo version under CC BY 4.0 (DOI 10.5281/zenodo.19288171) and the observatory\'s own site declares CC0 for them; the event polygons come from their public event report pages, and no raw data is redistributed here.',
    dfoCaveat: 'The polygons are regional and approximate, so an overlap means the wadi lies inside a region recorded as flooded, not that the wadi itself flooded.',
    dfoDate: 'Date',
    dfoBasin: 'Basin',
    dfoShare: 'Basin share of the event',
    dfoRain: 'ERA5 rain on the basin, max 24 h',
    dfoNote: 'The basin rain is the ERA5 reanalysis at points inside the basin over the event window (a day before, two days after), not an archived forecast: our forecast archive does not reach these dates. ERA5 under-reads desert convection, so a zero here means nothing in the reanalysis, not that no rain fell.',
    sources: 'Sources',
    srcBody: 'Current rain and forecast: Open-Meteo, hourly, UTC. Satellite imagery: NASA GIBS, GPM IMERG every 30 minutes. Basin boundaries: HydroBASINS v1.c from HydroSHEDS, and the Sinai basins from the AWS Terrain Tiles elevation model with governorate boundaries from Natural Earth. Governorate capitals: OpenStreetMap admin_level 4 relations, admin_centre node of each relation. Elevation: the Open-Meteo elevation model. Basemap: Esri Dark Gray.',
  },
}

export default function Method({ lang }: { lang: Lang }) {
  const t = C[lang as 'ar' | 'en']
  // The same file the legend and the wadi block read, so this page cannot print a second number for
  // the same forecast. The 14-day, 0.1 mm/h measurement still exists in hindcast.json and its script;
  // it is not shown here, because two numbers for one forecast read as not knowing which is true.
  const skill = useSkill()
  // The same rounding as the legend and the wadi block, from the same helper: 38% here and 38%
  // there, not 37.5% and 38% for the same measurement.
  const pct = (v: number | null) => pct1(v, lang as 'ar' | 'en')
  return (
    <section className="basin">
      <a className="back" href="#">{t.back}</a>
      <p className="eyebrow">{t.eyebrow}</p>
      <h1>{t.title}</h1>
      <h3 className="meth-h">{t.how}</h3>
      {t.howBody.map((p, i) => <p key={i} className="meth-p">{p}</p>)}
      <h3 className="meth-h">{t.limits}</h3>
      {t.limitBody.map((p, i) => <p key={i} className="meth-p">{p}</p>)}
      {skill.recent && skill.at && skill.file && (
        <>
          <h3 className="meth-h">{t.accH}</h3>
          <p className="meth-p">{t.accLead}</p>
          <table className="tbl">
            <tbody>
              <tr><td>{lang === 'ar' ? 'النافذة الأخيرة' : 'recent window'}</td><td className="num" dir="ltr">{skill.recent?.days[0]} → {skill.recent?.days[1]}</td></tr>
              <tr><td>{t.accPod}</td><td className="num" dir="ltr">{pct(skill.recent?.pod ?? null)}</td></tr>
              <tr><td>{t.accFar}</td><td className="num" dir="ltr">{pct(skill.recent?.far ?? null)}</td></tr>
              <tr><td>{t.accCsi}</td><td className="num" dir="ltr">{pct(skill.recent?.csi ?? null)}</td></tr>
              <tr>
                <td>{t.accSample}</td>
                <td className="num" dir="ltr">
                  {skill.recent?.basinDays} {lang === 'ar' ? 'حوض-يوم' : 'basin-days'} · {skill.file.basins} {lang === 'ar' ? 'حوضًا' : 'basins'} · {skill.file.thresholdMm} mm
                </td>
              </tr>
              <tr><td>{lang === 'ar' ? 'النافذة الأقدم، أجفّ' : 'older, drier window'}</td><td className="num" dir="ltr">{skill.older?.days[0]} → {skill.older?.days[1]}</td></tr>
              <tr><td>{lang === 'ar' ? 'أصاب / أنذر كاذبًا فيها' : 'caught / false alarms there'}</td><td className="num" dir="ltr">{pct(skill.older?.pod ?? null)} · {pct(skill.older?.far ?? null)} · {skill.older?.events} {lang === 'ar' ? 'حادثة' : 'events'}</td></tr>
            </tbody>
          </table>
          <p className="mon-note">{skillCaveat(lang as 'ar' | 'en', skill.file.ratioP99)}</p>
          <p className="mon-note">{lang === 'ar'
            ? 'القياس على الحوض لا على نقطة: أسخن خلية داخل الحوض، والأحواض الاثنا عشر كلها منابع بلا أحواض أعلى منها، فمساحة أعلى الحوض هي الحوض نفسه.'
            : 'measured on the basin, not a point: the wettest cell inside it. All twelve watched basins are headwaters with no upstream neighbours, so the upstream area is the polygon itself.'}</p>
          <p className="mon-note">{t.accCaveat}</p>
          <p className="mon-src">{t.accWhen}: {skill.at.toISOString().slice(0, 16).replace('T', ' ')} UTC · {skill.recent && skillLine(lang as 'ar' | 'en', skill.recent, skill.file.thresholdMm, skill.at.toISOString().slice(0, 10))}</p>
          {skill.stale && <p className="mon-note">{lang === 'ar' ? 'هذا القياس أقدم من شهر، فلا يُقرأ كأنه اليوم.' : 'This measurement is more than a month old, so it is not read as today’s.'}</p>}
        </>
      )}
      <h3 className="meth-h">{t.dfoH}</h3>
      <p className="meth-p">{t.dfoBody}</p>
      <p className="mon-note"><strong>{t.dfoCaveat}</strong></p>
      <div className="dfo-cards">
        {dfoRows.map((r) => (
          <div className="dfo-card" key={r.date + r.basin_en}>
            <div className="dfo-date" dir="ltr">{r.date}</div>
            <div className="dfo-basin">{lang === 'ar' ? r.basin_ar : r.basin_en}</div>
            <div className="dfo-nums">
              <span dir="ltr"><strong>{r.max24.toFixed(1)} mm</strong> <small>{lang === 'ar' ? 'مطر ERA5، أقصى ٢٤ ساعة' : 'ERA5 rain, max 24 h'}</small></span>
              <span dir="ltr"><strong>{r.share.toFixed(1)}%</strong> <small>{lang === 'ar' ? 'الحوض من مساحة الحدث' : 'basin share of the event'}</small></span>
            </div>
          </div>
        ))}
      </div>
      <p className="mon-note">{t.dfoNote}</p>
      <h3 className="meth-h">{t.sources}</h3>
      <p className="mon-note">{t.srcBody}</p>
    </section>
  )
}
