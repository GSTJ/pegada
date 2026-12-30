# Changelog

Generated from conventional commits by `.github/scripts/changelog.py`. Run `pnpm changelog` to refresh it.

## v1.7.5 (2026-12-30)

### Fixes

- **mobile:** ask once about launch alerts and use the right wording for any dog ([#404](https://github.com/GSTJ/pegada/pull/404)) ([`c870614`](https://github.com/GSTJ/pegada/commit/c870614d4997a0075ba83fd0f0e5a43fbabf19ff))
- **deps:** patch Expo signing, device detection and file matching ([#403](https://github.com/GSTJ/pegada/pull/403)) ([`f2f6eec`](https://github.com/GSTJ/pegada/commit/f2f6eec8ce50f75f59cb88ee44521abb45b8a52e))
- **api:** report server errors with real function names and the release ([#402](https://github.com/GSTJ/pegada/pull/402)) ([`10f8cae`](https://github.com/GSTJ/pegada/commit/10f8cae4785ca423c8cd62d59613bf19cdf581c7))
- **api:** give the database longer to wake up before failing a request ([#401](https://github.com/GSTJ/pegada/pull/401)) ([`9233396`](https://github.com/GSTJ/pegada/commit/92333964aecd004cc2bc2dd53e03bfc73ae67518))
- **web:** keep the dog and language on store links and add sitemap defaults ([#400](https://github.com/GSTJ/pegada/pull/400)) ([`c7a8b79`](https://github.com/GSTJ/pegada/commit/c7a8b79dac5a283d65a6fa081fc3b31e2eed81cf))
- **mobile:** make Retry on the error screen ask again ([#392](https://github.com/GSTJ/pegada/pull/392)) ([`5655348`](https://github.com/GSTJ/pegada/commit/5655348785e4403778a2f5dcb04b7b4ed2bbb40f))
- **mobile:** handle every swipe's answer, not only the last one's ([#397](https://github.com/GSTJ/pegada/pull/397)) ([`ac71392`](https://github.com/GSTJ/pegada/commit/ac71392e3732a8af437837fa8403f69206f2ac35))
- **mobile:** mask the message preview in the Messages list ([#394](https://github.com/GSTJ/pegada/pull/394)) ([`f220f22`](https://github.com/GSTJ/pegada/commit/f220f22fe80fd985335c284deb7afbc1a0800c92))
- **api:** remove both stored copies when a photo is removed ([#395](https://github.com/GSTJ/pegada/pull/395)) ([`8b51066`](https://github.com/GSTJ/pegada/commit/8b51066d504704cdf12f39b3ff2bf42e85c5815e))
- **api:** load the deck when only one radius step is left ([#366](https://github.com/GSTJ/pegada/pull/366)) ([`720593e`](https://github.com/GSTJ/pegada/commit/720593e9860ebca7b2d90437ae844657d43e2b35))

### Performance

- **mobile:** open on the last session's cards instead of waiting for the network ([#370](https://github.com/GSTJ/pegada/pull/370)) ([`38f0ab4`](https://github.com/GSTJ/pegada/commit/38f0ab44d6996b35447d720636b39daecc88a928))
- **mobile:** stop the Android frame loop while the app is in the background ([#398](https://github.com/GSTJ/pegada/pull/398)) ([`075bd44`](https://github.com/GSTJ/pegada/commit/075bd44d32f0ea4c2a02984968474cc258c85ae7))
- **mobile:** record one in ten sessions, not every one ([#387](https://github.com/GSTJ/pegada/pull/387)) ([`659066f`](https://github.com/GSTJ/pegada/commit/659066f2dbf52ec3c08a61eb8c02e354c3a580c7))
- **mobile:** turn on R8 for Android release builds ([#389](https://github.com/GSTJ/pegada/pull/389)) ([`c0ad7db`](https://github.com/GSTJ/pegada/commit/c0ad7dbf358aab55de3ef57e5cff340773fe017c))
- **mobile:** stop animating screens hidden behind the deck ([#393](https://github.com/GSTJ/pegada/pull/393)) ([`c7ee537`](https://github.com/GSTJ/pegada/commit/c7ee5375386e867f2292fee2195864f13712ddcd))
- **mobile:** stop refetching the likes list when nobody is looking ([#391](https://github.com/GSTJ/pegada/pull/391)) ([`33a47fb`](https://github.com/GSTJ/pegada/commit/33a47fb4e6c7d625dc0885838e7cf95822b4b8e8))
- **mobile:** hold the splash 2 s for the update check, not 10 ([#369](https://github.com/GSTJ/pegada/pull/369)) ([`527a6d4`](https://github.com/GSTJ/pegada/commit/527a6d4b6375b23f4d04cd94801173b63c624cbd))
- **mobile:** catch up a chat in one request, not one per loaded page ([#375](https://github.com/GSTJ/pegada/pull/375)) ([`c9e8e86`](https://github.com/GSTJ/pegada/commit/c9e8e86ea7d6c3d1583512fa7eb6a2c0584159db))
- **mobile:** send slider values to JS only when they change ([#372](https://github.com/GSTJ/pegada/pull/372)) ([`78c09c1`](https://github.com/GSTJ/pegada/commit/78c09c1cfb29e99d497f55aba3fd58f59f4eb70c))
- **mobile:** show the next card photo at once on Android ([#390](https://github.com/GSTJ/pegada/pull/390)) ([`ead7729`](https://github.com/GSTJ/pegada/commit/ead77298662c19735e28f257c16a72a71f9675a5))
- **mobile:** stop swipes from cancelling the next deck page ([#385](https://github.com/GSTJ/pegada/pull/385)) ([`0673e2a`](https://github.com/GSTJ/pegada/commit/0673e2a7e71ba430a8be05c0dba17e979417218b))
- **mobile:** stop the location step from spinning forever ([#383](https://github.com/GSTJ/pegada/pull/383)) ([`c3381a2`](https://github.com/GSTJ/pegada/commit/c3381a2a624769e931e9994c7228b860dd9c283f))
- **mobile:** stop downloading an unchanged matches list every 5 seconds ([#381](https://github.com/GSTJ/pegada/pull/381)) ([`80c49ef`](https://github.com/GSTJ/pegada/commit/80c49efc045c402aa4f76d10184e45819252c812))
- **api:** stop the likes badge from counting every like once a minute ([#371](https://github.com/GSTJ/pegada/pull/371)) ([`f011b48`](https://github.com/GSTJ/pegada/commit/f011b48404a3dbc291dfee5ed3b0eab32ae3229f))
- load small copies for avatars instead of full photos ([#382](https://github.com/GSTJ/pegada/pull/382)) ([`590bcd6`](https://github.com/GSTJ/pegada/commit/590bcd6abd4fa7aadcb0e29dd2e42ad64a9ee010))
- **api:** read a chat page without going through the whole chat ([#379](https://github.com/GSTJ/pegada/pull/379)) ([`dbfc180`](https://github.com/GSTJ/pegada/commit/dbfc18072ff459fc56c805b40db68ece5a2293f5))
- **web:** cache the dog share card briefly on the CDN ([#388](https://github.com/GSTJ/pegada/pull/388)) ([`10b3a83`](https://github.com/GSTJ/pegada/commit/10b3a831f86a7b7030f4a1420a7f547e86ebbe79))
- **api:** read only a dog's own matches for the Messages list ([#368](https://github.com/GSTJ/pegada/pull/368)) ([`c7e2b88`](https://github.com/GSTJ/pegada/commit/c7e2b882b31c9ee1e843cc46b8e15e459726a36f))
- **api:** find new dogs once per cron run, not once per person ([#380](https://github.com/GSTJ/pegada/pull/380)) ([`0e077a6`](https://github.com/GSTJ/pegada/commit/0e077a6caab0189336ef7d8462bfe6db1cfb298c))
- **api:** stop the unanswered match query rescanning messages ([#374](https://github.com/GSTJ/pegada/pull/374)) ([`8b80ffb`](https://github.com/GSTJ/pegada/commit/8b80ffbbf847bc5cc3a716b1e285b14d437d6e54))
- **api:** rank the deck before checking every dog's photos ([#373](https://github.com/GSTJ/pegada/pull/373)) ([`d52ffc4`](https://github.com/GSTJ/pegada/commit/d52ffc4a8a060587a381201d9bd3b679d08fc04c))
- **nextjs:** let the CDN keep the Portuguese site pages ([#386](https://github.com/GSTJ/pegada/pull/386)) ([`6061b18`](https://github.com/GSTJ/pegada/commit/6061b1844d05eb7969a11aa8a9945b73c3884b67))
- **api:** wake the database when a signed-out app opens ([#384](https://github.com/GSTJ/pegada/pull/384)) ([`81218fe`](https://github.com/GSTJ/pegada/commit/81218fed59837d8d88c346bf65db260659d97ec5))
- **api:** run functions in cle1, next to the database ([#365](https://github.com/GSTJ/pegada/pull/365)) ([`5725b85`](https://github.com/GSTJ/pegada/commit/5725b854b01f14c1185354183fd2ca16cfaee4de))

### Tests

- purge tests that can't catch anything and cut the CI wait ([#363](https://github.com/GSTJ/pegada/pull/363)) ([`3321635`](https://github.com/GSTJ/pegada/commit/332163534081f184c04d2f75167e5a287f4084d5))
- **api:** give the warm deck plan test a statement of its own ([#399](https://github.com/GSTJ/pegada/pull/399)) ([`74d6c2e`](https://github.com/GSTJ/pegada/commit/74d6c2ecd520bd743ffebee4cba1a9120775401c))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.7.4...v1.7.5)

## v1.7.4 (2026-12-24)

### Breaking changes

- **validation:** migrate localized profile forms to Zod 4 ([#330](https://github.com/GSTJ/pegada/pull/330)) ([`4ffb815`](https://github.com/GSTJ/pegada/commit/4ffb8156bf25318780ab4bedd197d0c68b39329f))
  Validation consumers must use Zod 4 issue shapes and constraint-level error callbacks. Forms with transforms must declare separate input and output types. Use the shared localized error map with the existing locale catalogs. Preferences require valid color and size values and number arrays. See CHANGELOG.md for migration steps.
- **codemod:** patch minimatch glob amplification ([`fba8f8a`](https://github.com/GSTJ/pegada/commit/fba8f8a01d401221b43878e83f9fd9d6a9f26d91))
  the private codemod now requires Node 20 or >=22 because minimatch 11 drops Node 18 support. Use npm ci inside .unistyles-codemod and npm run test:history to replay the historical migration ledger.

### Features

- **mobile:** native tab bar with Liquid Glass, equal icons and labels ([#357](https://github.com/GSTJ/pegada/pull/357)) ([`4554292`](https://github.com/GSTJ/pegada/commit/4554292e5f9486852a7ed8e1335ede94d69b0bcd))
- honest cold start, likes left counter and a real rewind ([#356](https://github.com/GSTJ/pegada/pull/356)) ([`a238007`](https://github.com/GSTJ/pegada/commit/a238007a18719121bcced865e200705e2313df4a))
- **mobile:** a paywall that explains itself, honest trials and a purchase flow that can't strand you ([#355](https://github.com/GSTJ/pegada/pull/355)) ([`9ed81fa`](https://github.com/GSTJ/pegada/commit/9ed81fa0a8ebe56b9c7f3c405899973c185b0a42))
- **mobile:** fewer, better-timed ads, local distance units and lighter photos ([#349](https://github.com/GSTJ/pegada/pull/349)) ([`c91efbd`](https://github.com/GSTJ/pegada/commit/c91efbdc8cd5275734fb41d51a959becd05a3b17))
- likes you, see which dogs liked yours ([#351](https://github.com/GSTJ/pegada/pull/351)) ([`fc89027`](https://github.com/GSTJ/pegada/commit/fc8902756c2088c5f2601c10006a9d8c4ce6c7d9))
- **api:** pushes in the recipient's language and a heads-up before the trial charges ([#350](https://github.com/GSTJ/pegada/pull/350)) ([`e1cbcf6`](https://github.com/GSTJ/pegada/commit/e1cbcf6ae46e3275683bf6abc79ebd1aaab6d089))
- **mobile:** privacy-safe session replay, onboarding identify, usage events ([#353](https://github.com/GSTJ/pegada/pull/353)) ([`306ad7c`](https://github.com/GSTJ/pegada/commit/306ad7c0a6897f5159340b77c9e270e7e0e2ad46))
- **web:** seção da Curvinha na landing ([#327](https://github.com/GSTJ/pegada/pull/327)) ([`ac6b81d`](https://github.com/GSTJ/pegada/commit/ac6b81d6b5f28aaad3cce2d628434062352a7763))
- **web:** link to Curvinha in the landing footer ([#323](https://github.com/GSTJ/pegada/pull/323)) ([`0109af0`](https://github.com/GSTJ/pegada/commit/0109af0c65216be9b6640bc733abc5677a712b28))
- **web:** Organization e WebSite no JSON-LD da home ([#325](https://github.com/GSTJ/pegada/pull/325)) ([`7ba426c`](https://github.com/GSTJ/pegada/commit/7ba426cb8618e3d6cae0bb48db3b328273a8e390))
- **web:** IndexNow com chave e script de envio ([#322](https://github.com/GSTJ/pegada/pull/322)) ([`b787d31`](https://github.com/GSTJ/pegada/commit/b787d319449ba229e8a161725bbbe4dcf1953ef2))
- **web:** llms.txt e llms-full.txt ([#324](https://github.com/GSTJ/pegada/pull/324)) ([`5fe3541`](https://github.com/GSTJ/pegada/commit/5fe354185809ac17f45abba49755a45a6afd9d03))
- **web:** robots com robôs de IA e noindex nas páginas legais ([#321](https://github.com/GSTJ/pegada/pull/321)) ([`98cff67`](https://github.com/GSTJ/pegada/commit/98cff67bca4e7c813c486f2ea2dbc6cd2828655a))
- **web:** site novo da Pegada ([#318](https://github.com/GSTJ/pegada/pull/318)) ([`0e14605`](https://github.com/GSTJ/pegada/commit/0e14605fba247c9ddd99e79fe1ff3f93d7928b2f))

### Fixes

- **deps:** update DOM and CSS parsers without breaking critical styles ([#362](https://github.com/GSTJ/pegada/pull/362)) ([`c27f4bb`](https://github.com/GSTJ/pegada/commit/c27f4bbf6905c835eb00f563919a22f2dc736080))
- **release:** stop squash commits entering breaking notes ([#361](https://github.com/GSTJ/pegada/pull/361)) ([`eeca72d`](https://github.com/GSTJ/pegada/commit/eeca72d33e6ee5f90b462ddadf8ba3ee831e226d))
- **deps:** harden selector and version range parsing ([#360](https://github.com/GSTJ/pegada/pull/360)) ([`757291a`](https://github.com/GSTJ/pegada/commit/757291a03abde7340000854223329c437dc8f8cf))
- **mobile:** stop Android crashing on launch with the Automatic theme ([#358](https://github.com/GSTJ/pegada/pull/358)) ([`c804225`](https://github.com/GSTJ/pegada/commit/c804225cfe1327fe974f86ca2208daea2964202a))
- **mobile:** paywall that never dead-ends, honest plan cards and funnel analytics ([#352](https://github.com/GSTJ/pegada/pull/352)) ([`cec6ee2`](https://github.com/GSTJ/pegada/commit/cec6ee2120374bc749d4b343aece1fb99e9eb17f))
- **api:** confirm premium right after purchase and stop the webhook from demoting payers ([#354](https://github.com/GSTJ/pegada/pull/354)) ([`8b56bf5`](https://github.com/GSTJ/pegada/commit/8b56bf5b0f4b66a775ac4f2f51f869dbc20c032e))
- **metrics:** restore scheduled readouts and property-key audit ([#348](https://github.com/GSTJ/pegada/pull/348)) ([`24ba2eb`](https://github.com/GSTJ/pegada/commit/24ba2eb7d37514dd2e23dceb3fde0ed2c0a9dd13))
- **security:** patch cross-spawn and glob 7 advisories ([#347](https://github.com/GSTJ/pegada/pull/347)) ([`7b1e4a2`](https://github.com/GSTJ/pegada/commit/7b1e4a290992f65665822494bc66d1d84e7810b3))
- **security:** patch Next.js and i18next initialization ([#344](https://github.com/GSTJ/pegada/pull/344)) ([`41de698`](https://github.com/GSTJ/pegada/commit/41de698077df03cc902e682c09aae94beb3ee720))
- **security:** patch dependency exhaustion and matcher cache poisoning ([#346](https://github.com/GSTJ/pegada/pull/346)) ([`203e9a5`](https://github.com/GSTJ/pegada/commit/203e9a51e9f166119430e5b7f45ab58a7def1b23))
- **security:** pin patched glob and cross-spawn ([#345](https://github.com/GSTJ/pegada/pull/345)) ([`974dcee`](https://github.com/GSTJ/pegada/commit/974dcee5bcc7858ec45ce7404328608b2f8f6b69))
- **security:** patch forge and XML parser advisories ([#338](https://github.com/GSTJ/pegada/pull/338)) ([`e9a6057`](https://github.com/GSTJ/pegada/commit/e9a6057e3216c3d3ee87fbf7057277bc9532fbdb))
- **test:** restore clean local integration runs ([#337](https://github.com/GSTJ/pegada/pull/337)) ([`209ea5b`](https://github.com/GSTJ/pegada/commit/209ea5b1862577a2b3d7e2d41dcab1ba7aa5abdf))
- **web:** restore original story preview artwork ([`6e13844`](https://github.com/GSTJ/pegada/commit/6e138447967a906642fb183607d871c10cc34057))
- **web:** correct dog share and story preview layouts ([`381b89d`](https://github.com/GSTJ/pegada/commit/381b89d54c294bd8e02e56a747414c640579d7fe))
- **swipe:** recover when the owner has no dog profile ([#331](https://github.com/GSTJ/pegada/pull/331)) ([`703c03f`](https://github.com/GSTJ/pegada/commit/703c03f7403ade206809c6d0b65c753a4b431c54))
- **deps:** patch transitive parsers and glob cancellation ([#332](https://github.com/GSTJ/pegada/pull/332)) ([`7339e8b`](https://github.com/GSTJ/pegada/commit/7339e8bfd828d8d9a346761a4f709e644d67abb3))
- **deps:** patch undici, fast-uri and DOMPurify security alerts ([#329](https://github.com/GSTJ/pegada/pull/329)) ([`1831f40`](https://github.com/GSTJ/pegada/commit/1831f40c67ecf395fd05518f4b2830b473914ebe))
- **deps:** bump next to 15.5.28 for GHSA-2464-fhr4-w9xw and GHSA-p3m5-59mp-jv5r ([#328](https://github.com/GSTJ/pegada/pull/328)) ([`25aa1b9`](https://github.com/GSTJ/pegada/commit/25aa1b950cd209eed3b89e5632ffa5619abda67b))
- **api:** let a stale session sign in again and put the code in the email text ([#320](https://github.com/GSTJ/pegada/pull/320)) ([`571efff`](https://github.com/GSTJ/pegada/commit/571efffcdfac788431d0d2cc3cc6e5315409c4d2))
- **web:** site flui com o scroll, mais rápido e com dica de swipe ([#319](https://github.com/GSTJ/pegada/pull/319)) ([`bece5e2`](https://github.com/GSTJ/pegada/commit/bece5e281f9728a490660cde941474dad50e23c2))
- **deps:** bump next to 15.5.27 and handlebars to 4.7.10 ([#316](https://github.com/GSTJ/pegada/pull/316)) ([`1b233e9`](https://github.com/GSTJ/pegada/commit/1b233e9ac1dd57b05fb26cefeb73a1153540882d))
- **deps:** bump postcss-selector-parser to 7.1.6 ([#312](https://github.com/GSTJ/pegada/pull/312)) ([`f4aad03`](https://github.com/GSTJ/pegada/commit/f4aad030bef2e6e20380d1cb53b61ebd47e8cc13))
- **deps:** patch sharp, shell-quote, source-map-js, joi, compression and tinypool ([#311](https://github.com/GSTJ/pegada/pull/311)) ([`0b98e09`](https://github.com/GSTJ/pegada/commit/0b98e0906e5d5bb65e7243513969ee551e264dbc))
- **deps:** bump dompurify, fast-uri and brace-expansion past their advisories ([#308](https://github.com/GSTJ/pegada/pull/308)) ([`417c790`](https://github.com/GSTJ/pegada/commit/417c790252abc49b6f075c1228d556608665144f))
- **deps:** bump undici to 7.29.1 ([#305](https://github.com/GSTJ/pegada/pull/305)) ([`3155071`](https://github.com/GSTJ/pegada/commit/3155071e252fad329d010d49ca55b019c5ce4813))

### Tests

- **metrics:** cover timestamp parsing and printing ([#310](https://github.com/GSTJ/pegada/pull/310)) ([`02fdee5`](https://github.com/GSTJ/pegada/commit/02fdee5bbd06c06da97aa7d2e9392ebfc7eada4e))

### Chores

- update Magic lint dependencies ([#359](https://github.com/GSTJ/pegada/pull/359)) ([`efc6f71`](https://github.com/GSTJ/pegada/commit/efc6f719b22e050c2a1aeaf4d897e67ee783176b))
- **claude:** PostHog plugin loads in this repo instead of globally ([#341](https://github.com/GSTJ/pegada/pull/341)) ([`c87cf85`](https://github.com/GSTJ/pegada/commit/c87cf8563fd220750e487ea2d162b0910d5f2948))
- **deps:** bump brace-expansion in /.unistyles-codemod ([#306](https://github.com/GSTJ/pegada/pull/306)) ([`cfed6ad`](https://github.com/GSTJ/pegada/commit/cfed6addeb0cc9e63fb2bfffc8275a6ba0be1c09))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.7.3...v1.7.4)

## v1.7.3 (2026-09-21)

### Features

- **api:** make the free daily like limit configurable ([`ab27f37`](https://github.com/GSTJ/pegada/commit/ab27f3777e1273b93cc036c03361ec61367f00dd))
- **ci:** explain push silence and date exceptions in the readouts ([`5afb1e8`](https://github.com/GSTJ/pegada/commit/5afb1e8723a285ee70f9e6cc93fa63db489f2967))
- **mobile:** tag analytics with the running update ([`7d4661b`](https://github.com/GSTJ/pegada/commit/7d4661b17dc4151fd6a9759a67f736d3c7c37a41))
- **api:** record reports instead of opening a mail draft ([`89c1416`](https://github.com/GSTJ/pegada/commit/89c14164a6051b77908488ff7b01fcbfcf6d24e1))
- **ci:** add push suppression and deck supply rows to the daily readout ([`560f943`](https://github.com/GSTJ/pegada/commit/560f943becdf827d4aeadca4c4a94b9aff5778f1))
- minimum app version per platform ([`5034bdc`](https://github.com/GSTJ/pegada/commit/5034bdca1b3675ff05568ffee365ee88a686810e))
- **ci:** show active users by city in the daily readout ([`94740fd`](https://github.com/GSTJ/pegada/commit/94740fd73f18f09d09748fc8e0c122090feea2e7))
- **api:** refill short decks with fallback tiers and a Deck Served event ([`793b9dc`](https://github.com/GSTJ/pegada/commit/793b9dc0d0d1e7339d61f28633ba5237da5c4549))
- **ci:** split subscription events by product in the daily readout ([`2a2d3e8`](https://github.com/GSTJ/pegada/commit/2a2d3e8d050bc054b847f05f5df047d5efdc1394))
- **mobile:** support a weekly plan and price aware savings copy ([`49a366e`](https://github.com/GSTJ/pegada/commit/49a366e7caec927ce27db8f9f2cac59ac91ed660))
- **api:** back off reengagement pushes progressively per user ([`048f693`](https://github.com/GSTJ/pegada/commit/048f693b7655beecef1b018e0d0bbd34bf2d735b))
- **ci:** paywall trigger and subscription period breakdowns in the daily readout ([`51cda1b`](https://github.com/GSTJ/pegada/commit/51cda1b14a9adc73fd29a79fe0c31a790780fc07))
- **ci:** events audit readout on the tracking issue ([`1e5dc6a`](https://github.com/GSTJ/pegada/commit/1e5dc6a6e855ee42aa157781bffea786a40987ab))
- **ci:** attribute returns to reengagement pushes in the daily readout ([`48ad0fa`](https://github.com/GSTJ/pegada/commit/48ad0fae4fae31063159a8cdab04d48fedde3c1a))
- **ci:** daily metrics readout on the tracking issue ([`86b2d6c`](https://github.com/GSTJ/pegada/commit/86b2d6c90b3a6e074f2dfbd8c71d269cf0157129))
- **api:** image moderation through the AI SDK ([`0d5bdbd`](https://github.com/GSTJ/pegada/commit/0d5bdbd9cf342d118291f457972dffae542b78c0))
- **mobile:** redesign the story card with the DM aberta and rolê ticket concepts ([`cc4d1c6`](https://github.com/GSTJ/pegada/commit/cc4d1c6d55c7838763768b47a278759be3142e0f))

### Fixes

- **mobile:** decouple the OTA runtime from the app version ([#303](https://github.com/GSTJ/pegada/pull/303)) ([`1e4cc53`](https://github.com/GSTJ/pegada/commit/1e4cc538aaf570e8ec0b2b31222164074e65c143))
- **api:** lock OTP codes out after too many wrong guesses ([#302](https://github.com/GSTJ/pegada/pull/302)) ([`5a26b59`](https://github.com/GSTJ/pegada/commit/5a26b59c251b64aeabbce63210c24c9df28cef88))
- **deps:** patch next, sharp and the transitive Dependabot criticals ([#301](https://github.com/GSTJ/pegada/pull/301)) ([`aaaa6a6`](https://github.com/GSTJ/pegada/commit/aaaa6a6ccb7de9470bb719a013ac6f6ebd90a88e))
- **api:** account for every reengagement candidate ([`bad601b`](https://github.com/GSTJ/pegada/commit/bad601b2eb731f5a472494df7c6779e7e18da283))
- **api:** await every seeded dog in the suggestion preference tests ([`f16737b`](https://github.com/GSTJ/pegada/commit/f16737b52e9db4c9a31df2d28f54cb50195cad27))
- **api:** stop the subscriptions webhook credential expiring on its own ([`43e331c`](https://github.com/GSTJ/pegada/commit/43e331cedb719893cfaae38b25eea275da6d5cc3))
- **ci:** show what upgrades bought and where subscription events go missing ([`e744fe0`](https://github.com/GSTJ/pegada/commit/e744fe037509274a1389fa92ebd021f81a61f940))
- **api:** accept real match ids in the chat routes ([`9d635a9`](https://github.com/GSTJ/pegada/commit/9d635a95471445ebbe2d239d2cfa64a2903529aa))
- **api:** moderate photos with a model the API key can call ([`32e4aec`](https://github.com/GSTJ/pegada/commit/32e4aec457e7af029de2670d4b5a5d10c49c43fa))
- **api:** report every reengagement cron run, not only the daily slot ([`59a9c9d`](https://github.com/GSTJ/pegada/commit/59a9c9dff84dc5d22ac51e1266fe8f6ba9658b41))
- **mobile:** look again when the keychain is not ready at launch ([`2fe092b`](https://github.com/GSTJ/pegada/commit/2fe092b4e1250ea9f53b6abba310127ed90cd153))
- **api:** let profile photos outlive a slow first form ([`08819e1`](https://github.com/GSTJ/pegada/commit/08819e1c6098979208329bca485c283709abf21c))
- **mobile:** keep a signed in user out of the sign in loop ([`9b11884`](https://github.com/GSTJ/pegada/commit/9b118844698583ab3d03c55422729f2262e6a3fb))
- **web:** bundle the Gilroy fonts with the image routes ([`2004bfa`](https://github.com/GSTJ/pegada/commit/2004bfa7990f697405b85514e5c622cfd97e4559))
- **api:** prune dead push tokens and stop retrying them ([`a2a5f9d`](https://github.com/GSTJ/pegada/commit/a2a5f9df2f5dbb7f18398952817dacc467eefb1f))
- **ci:** read exception names from the exception list in the events audit ([`b2fef42`](https://github.com/GSTJ/pegada/commit/b2fef42951575d78e383163a14692ad7cd744163))
- **ci:** correct the store build coverage note and audit exceptions ([`2b52a21`](https://github.com/GSTJ/pegada/commit/2b52a21cffe972faf32dbcdf2f562a5d9a2491e9))
- **api:** let the moderation mode alone decide whether photos are checked ([`0019875`](https://github.com/GSTJ/pegada/commit/001987571b7de0363e06decd993635a1128b370f))
- **web:** correct type and lockup metrics on the dog share surfaces ([`43d5926`](https://github.com/GSTJ/pegada/commit/43d59264b5891c458278d5f4d35eab094a20ab2f))
- **mobile:** story card pixel pass ([`5e86b5a`](https://github.com/GSTJ/pegada/commit/5e86b5ae811388747f933c2055dc1f7a1398a60a))
- **web:** keep the well-known files on the apex when it stops redirecting ([`e197e5e`](https://github.com/GSTJ/pegada/commit/e197e5e02ad382eb3812fdc600984c1d83b31522))
- **ci:** count active users from client events only in the daily readout ([`edd0656`](https://github.com/GSTJ/pegada/commit/edd065684a04ca123ecfff4022548702ca321455))
- **web:** serve the real Apple team in the app site association ([`c69acd6`](https://github.com/GSTJ/pegada/commit/c69acd695829dfa28ba0d484b476af6a737a0081))
- **web:** give the home page a Portuguese link preview ([`bb81316`](https://github.com/GSTJ/pegada/commit/bb81316714ba67a69a629a6029ded4eefd03ce8d))
- **mobile:** quiet the empty deck down to one action ([`1008dcc`](https://github.com/GSTJ/pegada/commit/1008dcc3d9fd1e71d1c31aa852ffb4e2904e646c))
- **database:** make the maestro seed idempotent ([`a5aac84`](https://github.com/GSTJ/pegada/commit/a5aac844efcaf6f54534f5a4c7c4b49bb0f5344a))
- **shared:** put the Portuguese interface in sentence case ([`2211964`](https://github.com/GSTJ/pegada/commit/2211964e02726f4b436d9d7a6b3da7fe7304ea9b))
- **mobile:** stop the sign in banner from cutting the hero headline ([`7dbdfaf`](https://github.com/GSTJ/pegada/commit/7dbdfaf0b2e864b84ad2eb44a9df8dec93688ed8))
- **mobile:** make the empty deck reachable and its done state readable ([`1bbc96e`](https://github.com/GSTJ/pegada/commit/1bbc96edb9aaba9d528c7fd9d642681eb2d77400))
- **api:** hold every re-engagement push to the local evening window ([`9dd5eee`](https://github.com/GSTJ/pegada/commit/9dd5eeeaf47ea6c63ef4d5f5164139e7b041089e))
- **web:** send the story page to the store instead of a waitlist ([`1a5a3f2`](https://github.com/GSTJ/pegada/commit/1a5a3f2cb4a41cc615e4a8a79e14b9ce28549226))
- **web:** localize the 404 and put it on the theme palette ([`0afe3d3`](https://github.com/GSTJ/pegada/commit/0afe3d35d314cd22230c5118d5b17c2950fafc5f))
- **web:** restore the dog share card's link preview ([`d1a5dfc`](https://github.com/GSTJ/pegada/commit/d1a5dfc525618116559c881b222ed23bb5e1250d))
- **nextjs:** serve the Play app signing key in assetlinks ([`9b2cf0f`](https://github.com/GSTJ/pegada/commit/9b2cf0f7b29bc57d595e87678f56799ce5570b0b))

### Tests

- **api:** pin the reengagement suite to one clock ([`b98cc7f`](https://github.com/GSTJ/pegada/commit/b98cc7f8cd1895ee4af6f51528348d23cfbc1388))

### Chores

- **ci:** run the daily readouts earlier so they land before the morning check ([`fb10910`](https://github.com/GSTJ/pegada/commit/fb10910a1d354cc65d019b5ecf2bc6061d29d525))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.7.2...v1.7.3)

## v1.7.2 (2026-09-02)

### Features

- **mobile:** share your dog from the empty deck and after the first match ([`a8046d0`](https://github.com/GSTJ/pegada/commit/a8046d0ac2bd19dba1b802cf9593604378b9c2a2))
- **web:** AI story landing with email capture ([`6ca7c00`](https://github.com/GSTJ/pegada/commit/6ca7c003e4b3c013075dc246be418561062785d3))
- **mobile:** share your dog's profile, with a story card ([`3c0c60a`](https://github.com/GSTJ/pegada/commit/3c0c60a2c5da80fc0356219db858530bd4af48cd))
- open pegada.app/dog links in the app, with a sign in hand off ([`2fbbb37`](https://github.com/GSTJ/pegada/commit/2fbbb3764fa761273d997b26c670ca6fd2dac135))
- attribute installs and signups to the dog that was shared ([`37fa5e2`](https://github.com/GSTJ/pegada/commit/37fa5e2f9382c3217630c18edcd41f6fabaf20ee))
- **mobile:** ask for a review right after the first match ([`f95737a`](https://github.com/GSTJ/pegada/commit/f95737a009dc001a62454360cc95535ab4ecca42))
- **mobile:** empty deck that keeps people around ([`b089947`](https://github.com/GSTJ/pegada/commit/b0899473adb153c2b20f2fb57315e72214ecd4de))
- **api:** scheduled re-engagement pushes ([`6d361e9`](https://github.com/GSTJ/pegada/commit/6d361e92051a48eb9f232946e180ed1952620c1c))
- **web:** enable PostHog on the marketing site ([`68f41d3`](https://github.com/GSTJ/pegada/commit/68f41d38b360a127298e9392d3f970932cf7367f))
- **mobile:** paywall without free trial, yearly first ([`ca85667`](https://github.com/GSTJ/pegada/commit/ca856671ea7c9535d8a444b46584ba8c5ebc79b6))
- **api:** persist subscription lifecycle for churn measurement ([`7d66cfe`](https://github.com/GSTJ/pegada/commit/7d66cfe961b346b332ad548d3934acb5542d051f))
- **analytics:** funnel events across onboarding, swipe, match, chat, paywall and share ([`c235ae6`](https://github.com/GSTJ/pegada/commit/c235ae6958532bb49b9064d48c3083cadbfe5f9f))
- **api:** track last activity per user ([`045ff4b`](https://github.com/GSTJ/pegada/commit/045ff4b179ca92a43b66d6736727089d241779e7))
- **web:** dog share page with real CTA and per-dog OG image ([#184](https://github.com/GSTJ/pegada/pull/184)) ([`58f0071`](https://github.com/GSTJ/pegada/commit/58f00719110f225fc4a0b25ca2467c2ddad61392))

### Fixes

- **mobile:** stop the swipe screen replaying the last notification tap ([`490f439`](https://github.com/GSTJ/pegada/commit/490f4393e037015b0a0c2c899a42647646bf00f9))
- **ci:** report the iOS E2E gate on every pull request ([`9d5e7a8`](https://github.com/GSTJ/pegada/commit/9d5e7a87ebfeacc12abf74fa9a6c2514ab95ea12))
- **database:** apply migrations during Vercel production builds ([`a4c5db8`](https://github.com/GSTJ/pegada/commit/a4c5db87e6897276d82be1d3efb91b45a8c095d3))
- **mobile:** drop 17+ age rating and dating signals from store metadata ([`5011516`](https://github.com/GSTJ/pegada/commit/5011516d427bd2b0e9fb9ce8ca96f5e9f91d3318))
- **mobile:** stop sending Android submissions straight to production ([#185](https://github.com/GSTJ/pegada/pull/185)) ([`6d3f9e6`](https://github.com/GSTJ/pegada/commit/6d3f9e6beac8f12aef2360de59ce11b6ca492805))
- **email:** serve the logo from our CDN ([#183](https://github.com/GSTJ/pegada/pull/183)) ([`164c7d5`](https://github.com/GSTJ/pegada/commit/164c7d5df140630b165fb13428779b9b7c6a6451))
- **mobile:** submit Android releases to production ([#182](https://github.com/GSTJ/pegada/pull/182)) ([`101dde3`](https://github.com/GSTJ/pegada/commit/101dde3a1d4696f71f7cfbfe5c79dc2448185600))
- **security:** close OTP and release integrity gaps ([#181](https://github.com/GSTJ/pegada/pull/181)) ([`d6f4518`](https://github.com/GSTJ/pegada/commit/d6f4518f9b7370d7fa6d4367e5e60823f0b6cfbe))
- **api:** constrain image upload grants ([#180](https://github.com/GSTJ/pegada/pull/180)) ([`cd6d0a0`](https://github.com/GSTJ/pegada/commit/cd6d0a0d7bf122af834bd6c81313d5520c65d47d))
- **api:** harden swipe access and quotas ([#179](https://github.com/GSTJ/pegada/pull/179)) ([`ee2cb23`](https://github.com/GSTJ/pegada/commit/ee2cb2308e008968af8402f6f85013ddb5b314bc))
- **api:** stop exposing private account data ([#177](https://github.com/GSTJ/pegada/pull/177)) ([`ac05702`](https://github.com/GSTJ/pegada/commit/ac05702b709591e43bee6c283125ad9d25170c5e))
- **deps:** update codemod postcss ([#178](https://github.com/GSTJ/pegada/pull/178)) ([`fba4489`](https://github.com/GSTJ/pegada/commit/fba44896ba5f883326515c7243dc3c0cfa8ab526))
- **mobile:** polish TestFlight gesture interactions ([#176](https://github.com/GSTJ/pegada/pull/176)) ([`5418d32`](https://github.com/GSTJ/pegada/commit/5418d324724304681e030cf7e7263bb6e317c768))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.6.2...v1.7.2)

## v1.6.2 (2026-08-30)

### Fixes

- **mobile:** mark photo grid clamp as worklet ([#174](https://github.com/GSTJ/pegada/pull/174)) ([`b89c975`](https://github.com/GSTJ/pegada/commit/b89c9750401af71ce7d96ec2155b68f19b54cb8f))
- **mobile:** drive photo action rotation from state change ([#173](https://github.com/GSTJ/pegada/pull/173)) ([`cf8c7d9`](https://github.com/GSTJ/pegada/commit/cf8c7d975ca15ea0b13f5af42f5121eba42ea04f))
- **mobile:** restore gestures after every photo drag ([#172](https://github.com/GSTJ/pegada/pull/172)) ([`9bf8679`](https://github.com/GSTJ/pegada/commit/9bf8679d5552818efd5c106f020f9faad4922ca0))
- **mobile:** drive slider press spring from gesture ([#171](https://github.com/GSTJ/pegada/pull/171)) ([`f64051f`](https://github.com/GSTJ/pegada/commit/f64051f9daf29b5aab8a69e1fda65a0b1c18cea5))
- **mobile:** keep slider labels inside screen edges ([#170](https://github.com/GSTJ/pegada/pull/170)) ([`f42c48e`](https://github.com/GSTJ/pegada/commit/f42c48e8d87920485c4b98689e528ef22254db60))
- **mobile:** clear unlimited preference limits ([#169](https://github.com/GSTJ/pegada/pull/169)) ([`190c264`](https://github.com/GSTJ/pegada/commit/190c264cf61645fd98d7a2f5fb4160d30d75cc1d))
- **mobile:** Android splash follows in-app theme on boot ([#163](https://github.com/GSTJ/pegada/pull/163)) ([`3e3a6cd`](https://github.com/GSTJ/pegada/commit/3e3a6cd33c12ad773e89ed025f6a0f7fdbabf7bd))
- **mobile:** drop Siri shortcuts and Control Center ([#164](https://github.com/GSTJ/pegada/pull/164)) ([`5a07447`](https://github.com/GSTJ/pegada/commit/5a074476608c58d5fde456e3a4b9f9e4ae2eda45))
- **mobile:** stop DraggableGrid crash and stale reorders in photo grid ([#168](https://github.com/GSTJ/pegada/pull/168)) ([`58e396b`](https://github.com/GSTJ/pegada/commit/58e396bc77448aef3fafd0ae8f1a64ddcd67192c))
- **mobile:** Automatic follows system dark on iOS ([#166](https://github.com/GSTJ/pegada/pull/166)) ([`247cfa1`](https://github.com/GSTJ/pegada/commit/247cfa1cd8874797b93b4dab5cb54c451fa6212f))
- **mobile:** slider value bubbles below the track, thumbs reach the ends ([#167](https://github.com/GSTJ/pegada/pull/167)) ([`85f77ae`](https://github.com/GSTJ/pegada/commit/85f77ae76d3e45643e1db99fc4b47a76bbfedc03))
- **mobile:** snap swipe cards back faster when the drag is short ([#165](https://github.com/GSTJ/pegada/pull/165)) ([`cd979fc`](https://github.com/GSTJ/pegada/commit/cd979fc5cd6e86b2e769caa05bb2224c92d756d2))

### Tests

- **mobile:** the grand journey, two accounts to a live match, recorded and DB-proven on both platforms ([#154](https://github.com/GSTJ/pegada/pull/154)) ([`12b5ff1`](https://github.com/GSTJ/pegada/commit/12b5ff180f468bc5394c25992408d79b76e646bb))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.6.1...v1.6.2)

## v1.6.1 (2026-08-29)

### Features

- **mobile:** add bidirectional dog profile hero transition ([#158](https://github.com/GSTJ/pegada/pull/158)) ([`eed957d`](https://github.com/GSTJ/pegada/commit/eed957d3dc264b4dc8f1eaaed75e82b1634b4e63))
- **mobile:** like-limit Live Activity, Siri shortcuts and a Control Center button ([#157](https://github.com/GSTJ/pegada/pull/157)) ([`d3fbd25`](https://github.com/GSTJ/pegada/commit/d3fbd256ee754ea82ee6f96702bad965e2857cd4))

### Fixes

- survive the cold-start login path and keep production warm ([#151](https://github.com/GSTJ/pegada/pull/151)) ([`d416c15`](https://github.com/GSTJ/pegada/commit/d416c1515e55ec7ac6f139fc6b9d520bf8c1f065))
- **mobile:** magic-modal bottom sheets, stop drag gestures popping the screen ([#156](https://github.com/GSTJ/pegada/pull/156)) ([`d23f938`](https://github.com/GSTJ/pegada/commit/d23f93851aae8075e86324b3d1337234a7191ccc))
- **mobile:** apply Automatic theme live, no restart needed ([#159](https://github.com/GSTJ/pegada/pull/159)) ([`09ae20a`](https://github.com/GSTJ/pegada/commit/09ae20ad8c0528cfe426762cbabeecb1d91bf5be))
- **mobile:** stop unistyles committing shadow updates for freed nodes ([#155](https://github.com/GSTJ/pegada/pull/155)) ([`5633e71`](https://github.com/GSTJ/pegada/commit/5633e7195053e8796b1f618828d16b5e2bd06d94))
- **mobile:** chat opens at the latest message, keyboard keeps your place, carousel edge bounce stops going black ([#152](https://github.com/GSTJ/pegada/pull/152)) ([`b20e902`](https://github.com/GSTJ/pegada/commit/b20e9026f44ab89b184cf2fca10c02a68af13f4b))

### Performance

- **mobile,web,db:** measured size, startup and polish pass ([#153](https://github.com/GSTJ/pegada/pull/153)) ([`70f8a3a`](https://github.com/GSTJ/pegada/commit/70f8a3a26fcaa5255d530c587d2941f20e2a4187))

### Other

- **mobile:** Slider and photo reorder on gesture-handler, kill swipe-back races ([#160](https://github.com/GSTJ/pegada/pull/160)) ([`fb27b15`](https://github.com/GSTJ/pegada/commit/fb27b15a63363639044789373bacdceb0391a1c3))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.6.0...v1.6.1)

## v1.6.0 (2026-08-27)

### Fixes

- **mobile:** keyboard handling and every bug the migration QA found ([#149](https://github.com/GSTJ/pegada/pull/149)) ([`1c5d682`](https://github.com/GSTJ/pegada/commit/1c5d682f10bb10b2a46d4eb358642fa68611b770))

### Refactors

- **mobile:** drop styled-components now that unistyles owns styling ([#148](https://github.com/GSTJ/pegada/pull/148)) ([`7cbf73e`](https://github.com/GSTJ/pegada/commit/7cbf73e6c421a3ee2083a5df21116edc85737d04))
- **mobile:** migrate styling from styled-components to unistyles ([#145](https://github.com/GSTJ/pegada/pull/145)) ([`3cce8b3`](https://github.com/GSTJ/pegada/commit/3cce8b30d6a14759fe78c3cca61b9bc2609b2b64))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.1...v1.6.0)

## v1.5.1 (2026-08-26)

### Fixes

- **mobile:** support Google Play Billing Library 8 ([#146](https://github.com/GSTJ/pegada/pull/146)) ([`4441cc4`](https://github.com/GSTJ/pegada/commit/4441cc458587984fa11ea89ac916dc82885ec5e6))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.0...v1.5.1)

## v1.5.0 (2026-08-10)

### Breaking changes

- **security:** harden sessions, images and dependencies ([#143](https://github.com/GSTJ/pegada/pull/143)) ([`4198189`](https://github.com/GSTJ/pegada/commit/41981894398313f4231828586de1ea25d6aa1dbc))
  Access tokens older than 30 days are rejected. Existing users with older sessions will need to sign in again.

### Fixes

- **mobile:** publish changed runtime inputs ([#141](https://github.com/GSTJ/pegada/pull/141)) ([`33fa8a5`](https://github.com/GSTJ/pegada/commit/33fa8a5eccf89a262a51c98dc41651d1da86c572))
- **release:** keep changelog inside release tags ([#139](https://github.com/GSTJ/pegada/pull/139)) ([`ebb33d3`](https://github.com/GSTJ/pegada/commit/ebb33d3717d8326b6a2fb69620de41041e20a5af))

### Dependencies

- bump brace-expansion to 5.0.9 ([#140](https://github.com/GSTJ/pegada/pull/140)) ([`cfb9c07`](https://github.com/GSTJ/pegada/commit/cfb9c0753d66c6a9b5357f4ed9d0731382df624f))

### Chores

- **deps:** enforce a 14-day package age ([#142](https://github.com/GSTJ/pegada/pull/142)) ([`344ac00`](https://github.com/GSTJ/pegada/commit/344ac002a1435dc5ee8ae475ba4182edb18c1893))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.0-rc5...v1.5.0)

## v1.5.0-rc5 (2026-08-03)

### Fixes

- **release:** preserve the full annotated tag message ([#137](https://github.com/GSTJ/pegada/pull/137)) ([`643f807`](https://github.com/GSTJ/pegada/commit/643f80761ce7edd1a7657ba22bac68d73276448c))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.0-rc4...v1.5.0-rc5)

## v1.5.0-rc4 (2026-08-03)

### Fixes

- **release:** preserve changelog headings in tag notes ([#136](https://github.com/GSTJ/pegada/pull/136)) ([`a869028`](https://github.com/GSTJ/pegada/commit/a869028b38a69e5fb8ecbf6a21c68d347548c0e1))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.0-rc3...v1.5.0-rc4)

## v1.5.0-rc3 (2026-08-03)

### Fixes

- **mobile:** harden PostHog release uploads ([#135](https://github.com/GSTJ/pegada/pull/135)) ([`a201ab5`](https://github.com/GSTJ/pegada/commit/a201ab59ba31bf7d792dc564c3ed918a1807833b))
- **release:** keep tag and release compare links aligned ([#134](https://github.com/GSTJ/pegada/pull/134)) ([`d6ca029`](https://github.com/GSTJ/pegada/commit/d6ca0298acb4083d4726cf3c462441605a6aa513))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.0-rc2...v1.5.0-rc3)

## v1.5.0-rc2 (2026-08-03)

### Features

- **mobile:** restore themed app icons ([#128](https://github.com/GSTJ/pegada/pull/128)) ([`b40436b`](https://github.com/GSTJ/pegada/commit/b40436b3b092e904b82d3612c6be054b04c78e8e))
- **mobile:** restore home-screen quick actions ([#127](https://github.com/GSTJ/pegada/pull/127)) ([`34cd604`](https://github.com/GSTJ/pegada/commit/34cd604e53b8a42e85789794cf7baf5f0f0c980d))
- **web:** show the app below the landing walkthrough ([#123](https://github.com/GSTJ/pegada/pull/123)) ([`494ade2`](https://github.com/GSTJ/pegada/commit/494ade270440f227d43baa8c2a5206b64cce75bd))
- **web:** explain the product below the landing hero ([#122](https://github.com/GSTJ/pegada/pull/122)) ([`5f97950`](https://github.com/GSTJ/pegada/commit/5f97950e127fc1298e80b09148813d501b5315a4))
- **web:** align the landing copy with the brand banner ([#121](https://github.com/GSTJ/pegada/pull/121)) ([`011b22d`](https://github.com/GSTJ/pegada/commit/011b22d49691659f32a4a73d24859e506e8197bf))
- **web:** show four real app screens below how-it-works ([#117](https://github.com/GSTJ/pegada/pull/117)) ([`2247681`](https://github.com/GSTJ/pegada/commit/22476817a61380c7ea3bf39ab619c2e91ed1aa8a))
- **web:** add features and how-it-works sections below the fold ([#116](https://github.com/GSTJ/pegada/pull/116)) ([`715c93d`](https://github.com/GSTJ/pegada/commit/715c93d32d328b08df9c9659c5b0b1e32d3e774c))
- **web:** align the landing copy with the brand banner ([#115](https://github.com/GSTJ/pegada/pull/115)) ([`740bc49`](https://github.com/GSTJ/pegada/commit/740bc49cc006c80355d85fd1558c989dec80efaf))
- **web:** canonical, hreflang and a real social card for the site ([#113](https://github.com/GSTJ/pegada/pull/113)) ([`8e71a7a`](https://github.com/GSTJ/pegada/commit/8e71a7a729c73c886259e0353d3a08273bd524a4))
- **observability:** route PostHog through magic-observability and unblock OTA sourcemaps ([#111](https://github.com/GSTJ/pegada/pull/111)) ([`19b8d55`](https://github.com/GSTJ/pegada/commit/19b8d551e9306b2afaa6faef074c6163606688d6))

### Fixes

- **api:** harden image ownership and request boundaries ([#133](https://github.com/GSTJ/pegada/pull/133)) ([`c8d75ba`](https://github.com/GSTJ/pegada/commit/c8d75bab90a0e3833675e0bfab8e469084d34732))
- **ci:** limit workflow token permissions ([#132](https://github.com/GSTJ/pegada/pull/132)) ([`af4a6af`](https://github.com/GSTJ/pegada/commit/af4a6afbcb5552efab591714874b2bef47669c1b))
- **auth:** consume one-time codes after login ([#118](https://github.com/GSTJ/pegada/pull/118)) ([`38eb8d8`](https://github.com/GSTJ/pegada/commit/38eb8d83ad8b4020497e2c9f8fa635374444d4db))
- **nextjs:** serve real robots.txt and sitemap.xml ([#112](https://github.com/GSTJ/pegada/pull/112)) ([`fb936e6`](https://github.com/GSTJ/pegada/commit/fb936e68c8adec84bf265e3f3842756861201838))
- **mobile:** give the widget and notification-service targets a team id ([#109](https://github.com/GSTJ/pegada/pull/109)) ([`2777a62`](https://github.com/GSTJ/pegada/commit/2777a62f9d92e05d1c25322d4b85041212587067))

### Performance

- **web:** serve the hero through next/image and right-size the icons ([#120](https://github.com/GSTJ/pegada/pull/120)) ([`793c277`](https://github.com/GSTJ/pegada/commit/793c277e942befcb03f800d45f15445c12a93967))
- **web:** serve the hero through next/image and right-size the icons ([#114](https://github.com/GSTJ/pegada/pull/114)) ([`1c12f1a`](https://github.com/GSTJ/pegada/commit/1c12f1a16eaeef8b6a9e1ce872afc9f38b13e8d6))

### Reverts

- **mobile:** back out the native feature drop for a visual review ([#124](https://github.com/GSTJ/pegada/pull/124)) ([`3f0d6ae`](https://github.com/GSTJ/pegada/commit/3f0d6ae82820aaa6a0e5da670e47c7ec0edd8e9d))
- **web:** back out the landing changes merged without review ([#119](https://github.com/GSTJ/pegada/pull/119)) ([`12cd457`](https://github.com/GSTJ/pegada/commit/12cd45723c2b6c15b99fd51395c2655d7f4904cc))

### Build and CI

- **e2e:** give the iOS build room to finish a cold build ([#106](https://github.com/GSTJ/pegada/pull/106)) ([`b251dfa`](https://github.com/GSTJ/pegada/commit/b251dfaa3c30d410eec16b5c69f229c6dc9b9296))
- adopt the magic oxlint/oxfmt/tsconfig stack ([#105](https://github.com/GSTJ/pegada/pull/105)) ([`1960e32`](https://github.com/GSTJ/pegada/commit/1960e3282fe7ed0d6bcf10bc3322b0f7c5c1e6c6))
- stop the release job pushing the changelog to main ([#103](https://github.com/GSTJ/pegada/pull/103)) ([`cec0cd2`](https://github.com/GSTJ/pegada/commit/cec0cd229b987027a0008c11e113c0185f3ff196))

### Chores

- **tooling:** track magic by tag and ban hand-built className ([#110](https://github.com/GSTJ/pegada/pull/110)) ([`84225fa`](https://github.com/GSTJ/pegada/commit/84225fa089627337fcfe65d46de8d888bffaac61))
- **deps:** let renovate own the github-actions bumps ([#108](https://github.com/GSTJ/pegada/pull/108)) ([`4ef266b`](https://github.com/GSTJ/pegada/commit/4ef266bf66bb7d019a654c4f2e4afaf096b21b3d))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.5.0-rc1...v1.5.0-rc2)

## v1.5.0-rc1 (2026-07-26)

### Features

- reply to chat messages straight from the notification ([#75](https://github.com/GSTJ/pegada/pull/75)) ([`69d0d85`](https://github.com/GSTJ/pegada/commit/69d0d858a837feaee4b46e2ccc2de2cf071112ba))
- **mobile:** home-screen quick actions ([#76](https://github.com/GSTJ/pegada/pull/76)) ([`64210c9`](https://github.com/GSTJ/pegada/commit/64210c9452cdd146b171c459d1b74d841c83d66d))
- **mobile:** dark iOS icon variant and Android themed icon ([#77](https://github.com/GSTJ/pegada/pull/77)) ([`7721cb0`](https://github.com/GSTJ/pegada/commit/7721cb0f0af6426bcd7419c7743e69a7a342e736))
- home-screen widgets with matches waiting for a reply (WidgetKit + Glance) ([#83](https://github.com/GSTJ/pegada/pull/83)) ([`b375c66`](https://github.com/GSTJ/pegada/commit/b375c66d65443bc7f8c6b2bf8a66e4e93b9578ec))
- **mobile:** add Liquid Glass to translucent overlays ([#78](https://github.com/GSTJ/pegada/pull/78)) ([`49fbcb3`](https://github.com/GSTJ/pegada/commit/49fbcb3778d0d545de60f944c6d868db83c46722))
- **mobile:** haptic feedback across swipe, match and purchase flows ([#74](https://github.com/GSTJ/pegada/pull/74)) ([`8b43721`](https://github.com/GSTJ/pegada/commit/8b43721a319c00e4b91b685f37f5759efd3b59d1))
- **legal:** add child-safety (CSAE) clause to Terms of Use ([#73](https://github.com/GSTJ/pegada/pull/73)) ([`56ccd98`](https://github.com/GSTJ/pegada/commit/56ccd98857c6f60542ec46e13a13a2be567db0bb))
- **mobile:** 1.4.0 release, GHA build pipeline, PostHog OTA env ([#63](https://github.com/GSTJ/pegada/pull/63)) ([`06149a2`](https://github.com/GSTJ/pegada/commit/06149a2f1e7c3df106ba3cadeb738eb64b594865))

### Fixes

- **mobile:** forward image props to Expo Image ([#86](https://github.com/GSTJ/pegada/pull/86)) ([`1a7ec86`](https://github.com/GSTJ/pegada/commit/1a7ec869f4d990adb1908c4bf16705dd51936e52))
- **mobile:** sort a copy of the matches cache, triage lint warnings ([#98](https://github.com/GSTJ/pegada/pull/98)) ([`bcd5b44`](https://github.com/GSTJ/pegada/commit/bcd5b44918f37a1a786be0802522e324e790b717))
- **database:** add the missing Image status and blurhash migration ([#97](https://github.com/GSTJ/pegada/pull/97)) ([`779ce65`](https://github.com/GSTJ/pegada/commit/779ce65a0d4f25f5498693c0bf016953d87430ac))
- **api:** scope the image move to the temporary upload folder ([#96](https://github.com/GSTJ/pegada/pull/96)) ([`652d6d2`](https://github.com/GSTJ/pegada/commit/652d6d29dd1f2365fe264e7fb3e648add89f160d))
- **api:** validate image URLs against the configured storage origins ([#94](https://github.com/GSTJ/pegada/pull/94)) ([`d3fc3cb`](https://github.com/GSTJ/pegada/commit/d3fc3cb48e3ae5709ce47b2337001e55398f008f))
- **api:** pass message delete ids in the right order ([#93](https://github.com/GSTJ/pegada/pull/93)) ([`b0f996e`](https://github.com/GSTJ/pegada/commit/b0f996e06d14d40ffac269bc83c9fb9c95e76bd6))
- **mobile:** dark mode error screen readability and splash flash ([#85](https://github.com/GSTJ/pegada/pull/85)) ([`cb9ced5`](https://github.com/GSTJ/pegada/commit/cb9ced5daa0bc8801492fc7895e939bd72f60dfc))
- **mobile:** key rich-text translation components ([#87](https://github.com/GSTJ/pegada/pull/87)) ([`e8e41a1`](https://github.com/GSTJ/pegada/commit/e8e41a1728b6c2f58f117f63638c38cf352f6cde))
- **mobile:** size language/theme picker sheets to their content ([#72](https://github.com/GSTJ/pegada/pull/72)) ([`5070de7`](https://github.com/GSTJ/pegada/commit/5070de7cb02cc62c1681d7641873e6a63f86ea69))
- **mobile:** stop the age-range slider triggering back navigation on iOS ([#71](https://github.com/GSTJ/pegada/pull/71)) ([`155a068`](https://github.com/GSTJ/pegada/commit/155a068335a90268ae1d3f9eefc2a9ee018fb64d))
- **mobile:** guard Appearance.setColorScheme against null theme ([#70](https://github.com/GSTJ/pegada/pull/70)) ([`ff0e512`](https://github.com/GSTJ/pegada/commit/ff0e51269d871b8fc4ea5350ba9dc859668c194b))
- **mobile:** stop the first request dying on the apex→www redirect ([#68](https://github.com/GSTJ/pegada/pull/68)) ([`170acff`](https://github.com/GSTJ/pegada/commit/170acffb96d465f6254595451207d29686e720c6))

### Performance

- **ci:** drop redundant Maestro driver warm-up from iOS PR gate ([#69](https://github.com/GSTJ/pegada/pull/69)) ([`144d50a`](https://github.com/GSTJ/pegada/commit/144d50a0a8fbf23bfbafd83adab10560f296516b))

### Dependencies

- force uuid 11 and fast-xml-parser 5, clearing both open advisories ([#100](https://github.com/GSTJ/pegada/pull/100)) ([`aa816ff`](https://github.com/GSTJ/pegada/commit/aa816ff1397695b2d651182482bf2b9d10ebfc64))
- force brace-expansion 5.0.8, patch minimatch to match ([#92](https://github.com/GSTJ/pegada/pull/92)) ([`8a54df5`](https://github.com/GSTJ/pegada/commit/8a54df5635a3f9c89f950761013c7d0f1e0b0da5))
- patch the Next.js and postcss advisories ([#91](https://github.com/GSTJ/pegada/pull/91)) ([`8fe8a6f`](https://github.com/GSTJ/pegada/commit/8fe8a6ffb5b66a0989af3d37c4aacc29501ab47b))
- clear the open Dependabot alerts ([#89](https://github.com/GSTJ/pegada/pull/89)) ([`cde392f`](https://github.com/GSTJ/pegada/commit/cde392f032a687bb2b2ba572f28e38ba9f898813))
- bump actions/setup-node from 6 to 7 ([#88](https://github.com/GSTJ/pegada/pull/88)) ([`1bde167`](https://github.com/GSTJ/pegada/commit/1bde1679e1fb2ea827c000a1f53a07daee024bad))
- bump actions/download-artifact from 7 to 8 ([#66](https://github.com/GSTJ/pegada/pull/66)) ([`1d62f67`](https://github.com/GSTJ/pegada/commit/1d62f6770cd4394eba8b09bcbc8597b1c56da666))
- bump actions/cache from 5 to 6 ([#67](https://github.com/GSTJ/pegada/pull/67)) ([`75b6952`](https://github.com/GSTJ/pegada/commit/75b69527bf10df620cd98fe8adc68d12905cd93a))

### Tests

- **api:** run the api suite on a single worker ([#95](https://github.com/GSTJ/pegada/pull/95)) ([`674279c`](https://github.com/GSTJ/pegada/commit/674279ce209e5cad62dfd5a5aaec07eb53068b2b))

### Build and CI

- generate the changelog, tag and GitHub release from conventional commits ([#102](https://github.com/GSTJ/pegada/pull/102)) ([`bc1f957`](https://github.com/GSTJ/pegada/commit/bc1f957963fb76e72c837754c310c9c6d5dcd4f1))
- run the test suite on branch pushes ([#99](https://github.com/GSTJ/pegada/pull/99)) ([`b843736`](https://github.com/GSTJ/pegada/commit/b84373634c6a236760e3dec7dbb476643f1b8960))
- **mobile:** fix release submit jobs, install deps, pin iOS ascAppId ([#65](https://github.com/GSTJ/pegada/pull/65)) ([`2bebb4b`](https://github.com/GSTJ/pegada/commit/2bebb4b1590523993b9f5e53ba5ac3cfb394d4b5))

### Chores

- license under AGPL-3.0 with a 7(b) attribution requirement ([#101](https://github.com/GSTJ/pegada/pull/101)) ([`4fcb212`](https://github.com/GSTJ/pegada/commit/4fcb21213c0b9fa147db6d394b9fda0b1a23fa4d))
- **mobile:** upload source maps to PostHog on release and OTA builds ([#84](https://github.com/GSTJ/pegada/pull/84)) ([`d93ae51`](https://github.com/GSTJ/pegada/commit/d93ae51e257a79968cb27b67ff5fd54ecb0a371b))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.4.0-rc7...v1.5.0-rc1)

## v1.4.0-rc7 (2026-07-06)

### Build and CI

- **mobile:** fix Gradle daemon Metaspace OOM + Android lint ExtraTranslation ([`adb2c5a`](https://github.com/GSTJ/pegada/commit/adb2c5ab68405105e95f7725174dc3d7636f524f))

[Full diff](https://github.com/GSTJ/pegada/compare/v1.4.0-rc6...v1.4.0-rc7)

## v1.4.0-rc6 (2026-07-06)

### Features

- dual-path image uploads, R2 for new clients, S3 legacy for shipped binaries ([#58](https://github.com/GSTJ/pegada/pull/58)) ([`818730c`](https://github.com/GSTJ/pegada/commit/818730c906c698c5ad28a2b163f8719fd8295e65))
- **database:** Neon pooled/direct URL split ([#57](https://github.com/GSTJ/pegada/pull/57)) ([`3aaf1b7`](https://github.com/GSTJ/pegada/commit/3aaf1b7abadda84864cdd419d19edafd8913d6f7))
- vendor consolidation, Cloudflare mail, Vercel Queues, PostHog, Next 15/React 19 ([#56](https://github.com/GSTJ/pegada/pull/56)) ([`5f6012d`](https://github.com/GSTJ/pegada/commit/5f6012d49655f636aa63ccb186b603987141ed0a))
- **mobile:** MAESTRO_E2E placeholder photo affordance for iOS 26 picker (#44) ([#46](https://github.com/GSTJ/pegada/pull/46)) ([`c34548b`](https://github.com/GSTJ/pegada/commit/c34548b69870e207452405ae2ea09dd557997466))

### Fixes

- **vercel:** drop apps/nextjs prefix from function path keys ([#61](https://github.com/GSTJ/pegada/pull/61)) ([`11c4dca`](https://github.com/GSTJ/pegada/commit/11c4dca46c4d3f69699816b7a346f5f7a76f5b39))
- **vercel:** register queue triggers from repo-root vercel.json ([#60](https://github.com/GSTJ/pegada/pull/60)) ([`4806326`](https://github.com/GSTJ/pegada/commit/4806326f74559ef41d457179c2d5dfc2cea76a9c))
- **mobile:** Hermes import.meta transform ([#59](https://github.com/GSTJ/pegada/pull/59)) ([`6057600`](https://github.com/GSTJ/pegada/commit/6057600e83cd2dca147796a705d319bcb89031cf))
- **ci:** make the e2e hard gate real, Release builds + the app/test fixes it flushed out ([#54](https://github.com/GSTJ/pegada/pull/54)) ([`365c8ce`](https://github.com/GSTJ/pegada/commit/365c8ce2f20761d72cad2ab8a22fadc1341446e4))
- **test:** logout flow taps "Logout" (one word) to match i18n string ([#39](https://github.com/GSTJ/pegada/pull/39)) ([`eb19284`](https://github.com/GSTJ/pegada/commit/eb192841eb53ed0b3c1bb88ccfb1e953fea7e6ab))
- **mobile:** ToS/Privacy URLs + StoreKit sim config + upgrade wall close hit area ([#37](https://github.com/GSTJ/pegada/pull/37)) ([`2cba6e5`](https://github.com/GSTJ/pegada/commit/2cba6e5eb90bc702f132424ac58fce5972867ffb))
- **mobile:** photo upload fails on iOS 26 Release build ([#36](https://github.com/GSTJ/pegada/pull/36)) ([`a076df4`](https://github.com/GSTJ/pegada/commit/a076df48f004d44bb816630f2883d1bead86297d))
- **mobile:** swipe stack UX (hit target, back nav, seed coverage) ([#38](https://github.com/GSTJ/pegada/pull/38)) ([`67b9e8b`](https://github.com/GSTJ/pegada/commit/67b9e8beb69a3d521cdf82e010144267376e4d58))
- **test:** Maestro login utility taps keyboard region on iPhone 17 Pro Max iOS 26 (#40) ([#41](https://github.com/GSTJ/pegada/pull/41)) ([`dedd6c4`](https://github.com/GSTJ/pegada/commit/dedd6c4207d2d506ed8708947ca6da188f5bb3cb))
- **test:** Maestro login email tap coord 65% -> 84% ([#28](https://github.com/GSTJ/pegada/pull/28)) ([`d807d1c`](https://github.com/GSTJ/pegada/commit/d807d1c2dfe7b26bfce52721983dacaea4406f43))
- **mobile:** grey gap at bottom of profile scroll (missing tab-bar inset) ([#27](https://github.com/GSTJ/pegada/pull/27)) ([`dfef6c6`](https://github.com/GSTJ/pegada/commit/dfef6c65afb3fe62b40f31447980221d0eeea954))
- **mobile:** surface real error when EditProfile image upload fails ([#26](https://github.com/GSTJ/pegada/pull/26)) ([`f17957f`](https://github.com/GSTJ/pegada/commit/f17957face26d1b353d8f1352376228cfe77728b))
- **mobile:** new chat messages appear at the bottom (FlashList v2 inverted drop) ([#25](https://github.com/GSTJ/pegada/pull/25)) ([`5f436fe`](https://github.com/GSTJ/pegada/commit/5f436fe500a5b10344620495e08a74a0e73af492))
- **mobile:** swipe screen top inset rendered grey instead of white ([#22](https://github.com/GSTJ/pegada/pull/22)) ([`530bbe6`](https://github.com/GSTJ/pegada/commit/530bbe6749507f9822ba0aa6021ad419de95324c))
- **mobile:** make RevenueCat failures non-fatal ([#21](https://github.com/GSTJ/pegada/pull/21)) ([`6d8f2dc`](https://github.com/GSTJ/pegada/commit/6d8f2dc851160edd5bceb1867d0f124c7795d718))
- **mobile:** remove invalid tabBarTestID + soft-fail e2e-mobile CI ([#20](https://github.com/GSTJ/pegada/pull/20)) ([`3c92175`](https://github.com/GSTJ/pegada/commit/3c921752d6db358648a52ef640d2a6ad081a2619))
- **mobile:** patch redux-saga ESM proxy double-unwrap ([#18](https://github.com/GSTJ/pegada/pull/18)) ([`f7b1bf3`](https://github.com/GSTJ/pegada/commit/f7b1bf3b5eccab172a7a9f2bff5fad4bd08327bc))
- **mobile:** bump react-native-purchases for Xcode 26 SubscriptionPeriod ambiguity ([#17](https://github.com/GSTJ/pegada/pull/17)) ([`edc1b73`](https://github.com/GSTJ/pegada/commit/edc1b73a3ef4f62bbb15890fb225d600bed27ec0))
- **mobile:** bump react-native-reanimated to 4.3.1 for worklets 0.8 compat ([#16](https://github.com/GSTJ/pegada/pull/16)) ([`74f51fb`](https://github.com/GSTJ/pegada/commit/74f51fba0368db3e455c3029dbac70badc72af27))

### Performance

- **test:** OTP per-digit wait 25ms (was 150ms) ([#23](https://github.com/GSTJ/pegada/pull/23)) ([`b84630b`](https://github.com/GSTJ/pegada/commit/b84630bac4d65b274bee4834a67293404c2ddc46))

### Dependencies

- bump actions/checkout from 6 to 7 ([#52](https://github.com/GSTJ/pegada/pull/52)) ([`1ff7c6f`](https://github.com/GSTJ/pegada/commit/1ff7c6fd40f7f70c2612889598e0fcba2eb4fb18))
- bump pnpm/action-setup from 4.2.0 to 6.0.9 ([#51](https://github.com/GSTJ/pegada/pull/51)) ([`762e7b5`](https://github.com/GSTJ/pegada/commit/762e7b550d0fdbb631cf4121523cfe3b5911085e))
- bump actions/setup-java from 4 to 5 ([#47](https://github.com/GSTJ/pegada/pull/47)) ([`6e9ad4a`](https://github.com/GSTJ/pegada/commit/6e9ad4a7b262206e638df1972469d5623557e349))
- bump actions/upload-artifact from 4 to 7 ([#48](https://github.com/GSTJ/pegada/pull/48)) ([`d514ce5`](https://github.com/GSTJ/pegada/commit/d514ce5bb0cfcf4ae1cabd19166ba4489cca1e24))
- bump expo/expo-github-action from 8 to 9 ([#50](https://github.com/GSTJ/pegada/pull/50)) ([`1a36baa`](https://github.com/GSTJ/pegada/commit/1a36baaebb71b2f4ab755b66e733883adbe07ae0))
- bump actions/cache from 4 to 5 ([#10](https://github.com/GSTJ/pegada/pull/10)) ([`2685820`](https://github.com/GSTJ/pegada/commit/2685820a120100f412c2f8af8dc926606686acc5))
- bump actions/checkout from 4 to 6 ([#9](https://github.com/GSTJ/pegada/pull/9)) ([`861df6d`](https://github.com/GSTJ/pegada/commit/861df6d27f331d8fbb4577c92daba94a7b5cd9c9))
- bump actions/setup-node from 4 to 6 ([#8](https://github.com/GSTJ/pegada/pull/8)) ([`06bf6d4`](https://github.com/GSTJ/pegada/commit/06bf6d450b3a5ddafc68571695fb4bb84289aae7))
- bump pnpm/action-setup from 4.0.0 to 4.2.0 ([#7](https://github.com/GSTJ/pegada/pull/7)) ([`794e394`](https://github.com/GSTJ/pegada/commit/794e394cc2b6c4c2d58f61263356066802a7c6fb))

### Tests

- **e2e:** rewrite flows 20-27 with real verifications + DB post-checks ([#43](https://github.com/GSTJ/pegada/pull/43)) ([`3f4bc69`](https://github.com/GSTJ/pegada/commit/3f4bc69d7e828d8fb81f16d2b8589ea712a40424))
- **e2e:** upgrade journey with BE-mocked purchase (replaces #16) (#25) ([#35](https://github.com/GSTJ/pegada/pull/35)) ([`158039e`](https://github.com/GSTJ/pegada/commit/158039eb8794d2d85bb046ff23d373364fb0aeeb))
- **e2e:** account-creation user journey flow (#20) ([#34](https://github.com/GSTJ/pegada/pull/34)) ([`4ac6a4e`](https://github.com/GSTJ/pegada/commit/4ac6a4e93b23f73041dc7339f98ced09c8ebd1d1))
- **e2e:** logout + delete-account journeys (#26+#27) ([#33](https://github.com/GSTJ/pegada/pull/33)) ([`a0c51dd`](https://github.com/GSTJ/pegada/commit/a0c51ddaff9d2afea19821455f481067ebfd6f90))
- **e2e:** preferences/location/language/theme journey (replaces #15+#17) (#23) ([#32](https://github.com/GSTJ/pegada/pull/32)) ([`ccc6c05`](https://github.com/GSTJ/pegada/commit/ccc6c05fb92cff57a5d5d1ac939f9fa7a9022069))
- **e2e:** profile + ToS + Privacy + Rate journey (replaces #13+#14) (#24) ([#31](https://github.com/GSTJ/pegada/pull/31)) ([`660521b`](https://github.com/GSTJ/pegada/commit/660521b30b877500e8ea3512cd15ca9c34be8349))
- **e2e:** real new-match modal journey (replaces #18 stub) (#22) ([#30](https://github.com/GSTJ/pegada/pull/30)) ([`1cc6611`](https://github.com/GSTJ/pegada/commit/1cc66113fe8a76147053bae18e13588361b57fcc))
- **e2e:** swipe-stack user journey (like/dislike/profile/report) (#21) ([#29](https://github.com/GSTJ/pegada/pull/29)) ([`66aeb22`](https://github.com/GSTJ/pegada/commit/66aeb22aaffb0fef57617d3171ac64b455eef078))
- **mobile:** tighten Maestro login helpers (real screen-advancing flows) ([#19](https://github.com/GSTJ/pegada/pull/19)) ([`1e110a4`](https://github.com/GSTJ/pegada/commit/1e110a4748ed0aae1866f35779d3af7eaf684fe6))
- **mobile:** add Maestro e2e smoke flows + CI ([#15](https://github.com/GSTJ/pegada/pull/15)) ([`6cbf8a8`](https://github.com/GSTJ/pegada/commit/6cbf8a87d9951da43a44b6a46b9c50b3f9b14976))

### Build and CI

- **mobile:** bump Android build timeout, guarantee Gradle cache save ([`e46b19b`](https://github.com/GSTJ/pegada/commit/e46b19b5481d9786b28ab1fb0b3b5e912cf0a23e))
- **mobile:** decode GoogleService secrets before pnpm install, not after ([`174b4d8`](https://github.com/GSTJ/pegada/commit/174b4d8c718fe0633fc3207ffd735e673bfcfed9))
- **mobile:** fix GoogleService file delivery for eas build --local ([`a16d58d`](https://github.com/GSTJ/pegada/commit/a16d58d52ce299526eb17462611c6bf9ec28dd5f))
- **mobile:** write real GoogleService files before local EAS builds ([`bbb36a8`](https://github.com/GSTJ/pegada/commit/bbb36a80de8703bdfa770c18a5b406de9aedc034))
- **mobile:** add GHA release workflow, EAS local builds + manual submit ([`ec59077`](https://github.com/GSTJ/pegada/commit/ec5907736594407316968fa5a538274ccbd20794))
- e2e fingerprint cache, bundle swap, dead-time cuts, sharded extended suite ([#62](https://github.com/GSTJ/pegada/pull/62)) ([`f85e0c6`](https://github.com/GSTJ/pegada/commit/f85e0c6fdae8ae5d8e45c5546f71d30be22a1272))
- **e2e:** make Maestro CI a real gate (no more continue-on-error) ([#42](https://github.com/GSTJ/pegada/pull/42)) ([`4e25347`](https://github.com/GSTJ/pegada/commit/4e2534784d1158825c3fa62a3a1b65968f54f5b1))

### Chores

- gitignore + deps cleanup (session replay dep, stray app.json) ([#64](https://github.com/GSTJ/pegada/pull/64)) ([`c2a2776`](https://github.com/GSTJ/pegada/commit/c2a2776a537e6f7b4073cec7e96a930c50dfbd1e))
- gitignore local artifacts (env.production, maestro screenshots, claude worktrees) ([#53](https://github.com/GSTJ/pegada/pull/53)) ([`e834c93`](https://github.com/GSTJ/pegada/commit/e834c93b85b14c3ffc0400aa422018f716c52105))
- **test:** auto-seed Maestro test DB state on every flow run ([#24](https://github.com/GSTJ/pegada/pull/24)) ([`c653c2d`](https://github.com/GSTJ/pegada/commit/c653c2dace17f3b707617ebb07aaf16591aa63a2))
- upgrade Expo SDK 51 → 55 ([#14](https://github.com/GSTJ/pegada/pull/14)) ([`109cd6e`](https://github.com/GSTJ/pegada/commit/109cd6ee550baecb1469027ad936f1094c6cfe8c))
- migrate from ESLint+Prettier to oxlint+oxfmt ([#13](https://github.com/GSTJ/pegada/pull/13)) ([`d9c2a74`](https://github.com/GSTJ/pegada/commit/d9c2a743cbd89add20843a435ce317a18a8e9549))
- dependency bumps (2026-05-18, 7-day rule) ([#11](https://github.com/GSTJ/pegada/pull/11)) ([`3943797`](https://github.com/GSTJ/pegada/commit/394379784c16cab6b5fda28ec085466464cc4027))

### Other

- **mobile:** bump version to 1.4.0 ([`08f898c`](https://github.com/GSTJ/pegada/commit/08f898cec3b9cf121a7f81392162d591bcd3a173))
- ✨ Update README.md ([`624372d`](https://github.com/GSTJ/pegada/commit/624372d88b9e0bb852efda278dbd6b5441a7b532))
- ✨ Update README.md ([`3fe92f1`](https://github.com/GSTJ/pegada/commit/3fe92f1bd43a4b134e183b188e3b316e84758266))
- ✨ Add banner to README.md ([`10b045b`](https://github.com/GSTJ/pegada/commit/10b045b6175b95a91639092b4177b665e5e81c70))
- ✨ Add logo asset ([`559f233`](https://github.com/GSTJ/pegada/commit/559f233a31d7f2bb7e13afabec2eb1e89361020e))
- 🚀 Make it Open-Source! ([`e9f2e57`](https://github.com/GSTJ/pegada/commit/e9f2e579cc34ab55ab07cfab3598f38cce935114))

[Full history](https://github.com/GSTJ/pegada/commits/v1.4.0-rc6)
