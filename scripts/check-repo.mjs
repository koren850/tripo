// What must never reach the public repo, checked over the whole history and the index (CI runs it; so can you):
//   node scripts/check-repo.mjs [folder]
// 1. Images and videos: only the exact files listed below (path + git blob id), so a photo can't slip in, not even one
//    added and removed again. Found by file name and by content. To add one: check it holds no real person, place or metadata,
//    then add the line this script prints.
// 2. The pictures in docs/ together stay below 9 MB: the guides have recordings of how to use the app, of a few hundred KB
//    each, and still have to open quickly on a phone.
// 3. Every author, committer and tagger address is a "noreply" one (GitHub → Settings → Emails → keep my email private).
import { execFileSync } from "node:child_process";

// git ls-files -s <image> prints the blob id.
const IMAGES = new Set([
  "docs/brand/lockup-dark.svg c062558ca244684e920bd526efc308725b1488fe",
  "docs/brand/lockup.svg ed351d27847d4f13ae68f599d2fa0bc9a2d1ae99",
  "docs/brand/logo-clear.svg ad6fcb027cd9956ffa6a905e04fec8dd509ee9da",
  "static/tripo.svg ad6fcb027cd9956ffa6a905e04fec8dd509ee9da",
  "static/word.svg b6e3c9246eaefa84debdf96254901845c53c9e10", // the name from lockup.svg, in the colour of the text around it
  "docs/brand/logo.svg 3c5d8f2d22080064449180e4e34dda66f059c1a9",
  "docs/brand/social.png cc1c99083f507386b78c14f0bac3e1936a77f1d6",
  "docs/brand/tripo-3d-still.png 6a19cfa9d91b1ca111b68c378302fefdd4406f08",
  "docs/brand/tripo-3d.gif 2841c8a327ff7e66d1a4f64f350fbf04466616f0",
  // npm run screenshots: the app with invented trips. The links and QR codes in them led to localhost, to sites that were
  // removed again, and their address is replaced by an invented one
  "docs/shots/add-place-still.webp 57b00f12e88f6a234486df6b245d088b6272cc2d",
  "docs/shots/add-place.webp 0f7e0777d0f26257a970a10e2e92b1f4d82f5f01",
  "docs/shots/admin-phone.webp 24ac347ab1ee22e4f0eec81b21e366acf4a5ef8a",
  "docs/shots/claude-still.webp fd07bbcac298eb28a9c97c876641e8432ca94aa7",
  "docs/shots/claude.webp 9c94fcf87f05685828b404a2d9f0535d22b52842",
  "docs/shots/code-phone.webp 23f02dc418744f6d61e00d9c37b43068cc5efc72",
  "docs/shots/day-phone.webp 6681e8708ca7fa699ec338aebd6dc123655d0835",
  "docs/shots/filters-phone.webp 246beceab09171e7666a001d6dcf9cc7f42b651f",
  "docs/shots/first-trip-still.webp 1fa7900f49651147f8a03b0b673e41faccc00138",
  "docs/shots/first-trip.webp 87e38f88c5b114e6ac56b9b64f512966f366f17d",
  "docs/shots/hike-phone.webp 20d23ae6df99357df98bc25fa70dd07572aa52de",
  "docs/shots/hike-place.webp 729f44e4e8540568b4acc27112605a68ca2891c5",
  "docs/shots/home-phone.webp e1897ada9d95f68778113a1d76a8f46cdb2f7c6c",
  "docs/shots/host-menu-phone.webp a88c1fcdbe9e6f25a3ab49adc9fa490627ceb63a",
  "docs/shots/import-phone.webp dae4a742ab8b3451a29585de017c04e534bea5d8",
  "docs/shots/invite-still.webp 5fed93a56608113eca87a229063f555c27ea3772",
  "docs/shots/invite.webp f0e245f4d2ed81a77773dea3e8f4d4f14deee646",
  "docs/shots/join-phone.webp 94af3a280b241745838210034eaff608281fcb7d",
  "docs/shots/language-phone.webp 29bbb012340fea4a03d1258f452ffe28b6a6c184",
  "docs/shots/list-phone.webp 2c839fc56501ba8fa4ea68cd77ed236af0b637e7",
  "docs/shots/live-still.webp 8376a97aafa34bcb9fe0fcc82c97fbab0e9f57d0",
  "docs/shots/live.webp e81b36da9e33d8c72791c94dc6b7bde7f3c9197e",
  "docs/shots/map-laptop.webp 3248ed4124b615b3d1fd458d1cd7d85f0ec4c2f3",
  "docs/shots/map-phone-dark.webp 5cf06dc3566f8e1f68b55e609c19113e9bbbc53b",
  "docs/shots/map-phone.webp 580a01743481946128791074100c69366355a81c",
  "docs/shots/meet-phone.webp 52bdcbf7507675d19cfb923af4bee873dfd72ffa",
  "docs/shots/offline-still.webp c96250cb2be213fac1439b01cf19c386d005aea8",
  "docs/shots/offline.webp 076d1966ae1e2785b2a0bbca473ac746406f11fc",
  "docs/shots/one-sentence.webp bcfada0514ddd001c57b689f9acb6a049d33ec7a",
  "docs/shots/place-phone.webp a7b8cd9aa06643425f117810adf9f3685b4a9c3e",
  "docs/shots/restore-still.webp b32f21877ccc53ae3199595b1cfd548c6b79d3c1",
  "docs/shots/restore.webp 7efb3bf7f1eebf1bcf0ece73f2e973a560d0c579",
  "docs/shots/settings-phone.webp 8ab8d55fd675bd8f3a75a4aa408c212cd86ef5cc",
  "docs/shots/setup-still.webp 3e3e438d77a53678806a6bf1a0645e2cd8027550",
  "docs/shots/setup.webp f2656bac4b05251f540fac452933390f4fdb8fd1",
  "docs/shots/shape-phone.webp ce2146467bd874b32d8a73d9dc3eaf282bc24251",
  "docs/shots/tour-still.webp 53b0de59a366893728643a9fafa71bdd591f1d0a",
  "docs/shots/tour.mp4 fa82fde9d6de4bc6f0c56c3161b7068998852a6f",
  "static/shot-list.webp db8f06d4e7b81e199a0b7f79ffc89e85fb2a38c4",
  "static/shot-map.webp c4ed58b8e33260837920a253d312834b16505948",
  "static/shot-place.webp 8e8d8395214c977091ef55d8aae95c8367ebf4f5",
  "docs/shots/add-place-still.webp 831a9fd2e3d03f5135f57808acd8bf6462719b56",
  "docs/shots/add-place.webp c3eaea318fd95ce37b800d766b109850aee33f0a",
  "docs/shots/admin-phone.webp df6e3a7d2add67fc8de6f160d6067ea4ebb59818",
  "docs/shots/claude-still.webp 1b43041fc4550571cadc80f62a2cac5c1f8685e0",
  "docs/shots/claude.webp 4030a0d19aeb0ee7098aff6dfac1a3ebbf32b0a7",
  "docs/shots/code-phone.webp 8deb950ab7d3574331d90fd566ac92bfa002fdba",
  "docs/shots/day-phone.webp e4d525f8d31fbca6900befb0a54d14304793b95b",
  "docs/shots/filters-phone.webp e0706297046cc32a57ca50b74dfc0c33bc66ea0f",
  "docs/shots/first-trip-still.webp d22b99d0f0d78004c4c4466baff0f123b08e2326",
  "docs/shots/first-trip.webp d74a5a2adb0ea15524b37fc134db617b0c40c67e",
  "docs/shots/hike-phone.webp 20493d303823c13bba2d00132340c5723e367fed",
  "docs/shots/hike-place.webp 36e55e533194c7950121ec7bf71f1e12c3cb5cd9",
  "docs/shots/home-phone.webp 7c8377d40c4b129f0c0abac874ee7f56774b5839",
  "docs/shots/host-menu-phone.webp 332821fa7db50bddccea9f4aa305a0db710d4bfb",
  "docs/shots/import-phone.webp d3cd2c29e687461c60531f753e6a15f25fcbb6ea",
  "docs/shots/invite-still.webp d4059040ffd1f5fa3b87f9f338d30b9ca41e0c8b",
  "docs/shots/invite.webp 86fa84fc0c6d6599776c23c084eda26c953ef9da",
  "docs/shots/join-phone.webp 50a56111639e37962b3e7d7abe2272732c5a429a",
  "docs/shots/language-phone.webp 7680d4e020ded3cc1ea01a5c3d9c91f75b7ce03e",
  "docs/shots/list-phone.webp 107d6156408d6e8ce14a3fbc102accd769e617da",
  "docs/shots/live-still.webp 058c2bbf617a1619cd16a7261b2977c2900cbbbe",
  "docs/shots/live.webp 61a856dd0273fb57c7454e2dd9ee5aa37fba3248",
  "docs/shots/map-laptop.webp 404497411dcdc4e4f97d0c6429594eb67714ad44",
  "docs/shots/map-phone-dark.webp 328cec5fb6d68c0275ac6072337b5158a95d08a6",
  "docs/shots/map-phone.webp f0231a93e4941c5cacf24e7cc27bf860b1647c46",
  "docs/shots/meet-phone.webp 8f30868a6d9959f03e2fe8cd04ca04f4d498b8a2",
  "docs/shots/offline-still.webp 3c83d441496e926c59443b7882967382dd65fd03",
  "docs/shots/offline.webp 93b44740bf6276c41521ee4f375b62cf60249c7c",
  "docs/shots/one-sentence.webp 973716e601a57bb5ba01750b3dbed5e36737488d",
  "docs/shots/place-phone.webp e27c5c78191eb0593c0b38955816c69be5d5bebb",
  "docs/shots/restore-still.webp dc25bae8ac9ff2e065bc843218252f8d486ec1bb",
  "docs/shots/restore.webp 5003c55d7b3eae18b66c030363e482952a012cd7",
  "docs/shots/settings-phone.webp 144dfde790577f7eaaa0b05f3f466e684661da32",
  "docs/shots/shape-phone.webp fe68a53f322cdae49661715662b4d8d096a18252",
  "docs/shots/setup-still.webp 9bc71741e5fa0db11e7216f10bf19521dcbf003a",
  "docs/shots/setup-terminal-still.webp eb8f4223297f0c376f38d22653b9d602bee41dd1",
  "docs/shots/setup-terminal.webp 69e18e1f648996b247a9e33c88468a7dcb6d8224",
  "docs/shots/setup.webp 6756ea133d0b30ba6fd5b716f542c08b6b8604e6",
  "docs/shots/tour-still.webp f3de678a3ae4ef1834fb4c9488a95b7a9b246210",
  "docs/shots/tour.mp4 ce53043b210603d998b5392abf9ef4fe7adeadfa",
  "static/shot-list.webp 925f854098aa2c673b1bf083a0cd1f0e336d803f",
  "static/shot-map.webp 5fae7283d611333dce6f86148c350da72aec62bc",
  "static/shot-place.webp 3f1bd1413104be522d495c2745944064384f01b1",
  "static/apple-touch-icon.png f21ccdd1651ce4b55492606a08428fb891dc5cc4",
  "static/favicon.ico 532614433c67e7699b940898c98028bb4b785074",
  "static/favicon.svg a1ca3533a9df72a2e1d00c12dbf419cffbc2eddc",
  "static/icon-192.png 2724f76e1a55bc6bdb464c9c51d3b9c9cf981207",
  "static/social.png cc1c99083f507386b78c14f0bac3e1936a77f1d6",
  "static/icon-512.png 3e62f1e179ceec40aa9893aaa1687eb4eae4653d",
  "static/icon-maskable-512.png 954070361df81a9e97e9505970c3d78a05c66a3c",
  "test/fixtures/photo-s.jpg d9d1aef3ba363ca8f8daf62dcf996119f3b6357d", // a generated colour card
  // earlier ones, still in the history
  "docs/shots/day-phone.webp 4926b81ce65b2da0c1a08504d83c16b1c9923a9e",
  "docs/shots/filters-phone.webp be9ff9d7a404a257656cfe98f9f53bac5b01784a",
  "docs/shots/language-phone.webp 74dc67ef86fbed84b8d1d60fda66800129f8e266",
  "docs/shots/list-phone.webp feb8979b37cccf7fdb12c51aa795ef8eeb2e8343",
  "docs/shots/live-still.webp 5d57e6c6de8e8cbc67f0dbc5b27ea6639b66efc6",
  "docs/shots/live.webp 161c868aa3094e6012e3e470903530b6b4435a39",
  "docs/shots/map-laptop.webp c02b78a2e75ef8c88cf242b1cca973692dbff4f0",
  "docs/shots/map-phone-dark.webp 088376f440cf12a998ebdf2bfa03490d5e7b72f4",
  "docs/shots/map-phone.webp cfba5d4176491651eeb480eaee96b7cc48e65667",
  "docs/shots/offline-still.webp f91127c0780cf4ec030ec0fcc96f2d09267796bb",
  "docs/shots/offline.webp 4523d815ac282cdd1b5dd8b8bbc7295c2da02316",
  "docs/shots/place-phone.webp e6c21f056bbcb177ac46cc672aa62d98d0d8dec3",
  "docs/shots/restore-still.webp 137713f18db3d575597ed013d61a92421786cde5",
  "docs/shots/restore.webp df230d7624f57c8f58b12bd1cb4489c9e1619298",
  "static/shot-list.webp e1caab7c6068bab5465f992931f66be99a78534b",
  "static/shot-map.webp 874fd59bb0e7a6ef4beec4ca09f1c77c55754f63",
  "static/shot-place.webp 52688150f337016bbbbda0b15ee784bf653ecf6a",
  "docs/shots/tour-still.webp d379e25ed5bd3ec29dd697fd83ed04e6ffde4b98",
  "docs/shots/tour.mp4 0032ec40fb83143c2b4b77e1f0dfa5ea2c49ec47",
  "docs/shots/invite.webp 5fb136be4a47ff3ffeb9becc5b0b55efc33cfacd",
  "docs/shots/language-phone.webp edb9233fc3a4b4b8798d96260c6072c826941f33",
  "docs/shots/add-place-still.webp a66486833af50502560a511b0a8dc28f668420be",
  "docs/shots/add-place.webp 2be2012aee69876c42759b729cb97c6985bf6811",
  "docs/shots/claude.webp f26253279f8f78a0257cf3ca7ea9ae51c1ca0819",
  "docs/shots/code-phone.webp 7054067c8a9c7acc3161a64479b0db227c1127e9",
  "docs/shots/day-phone.webp 2fc03898248436279adb3edcd4d92c2a0ca9e6c1",
  "docs/shots/filters-phone.webp 227a5b1f3bba0fdd2d93ba31305e2a2bd9f657f2",
  "docs/shots/first-trip.webp 071046fb6aeabf7b466ccb5a4f481f5a7f46d865",
  "docs/shots/hike-phone.webp dbfba258ec614b0daaabb56d483f774be388f8aa",
  "docs/shots/home-phone.webp a991c425cafd93e913cd7f221ffb20bc92b150e6",
  "docs/shots/host-menu-phone.webp b45adb5caa224850ca5f9ef65caf0ddb83769639",
  "docs/shots/invite-still.webp 50543254d4fdc716126f6003338b53c36d32b68a",
  "docs/shots/invite.webp 2f53524e0d296990cec87c71884f7b38d430d28a",
  "docs/shots/join-phone.webp ded95f84a82057caaa19d868506ef808275f8670",
  "docs/shots/language-phone.webp 41b59066a664054ec9ad4f6d5d6055d68f16a0d8",
  "docs/shots/list-phone.webp ede3e5b45c46480deff89f2c1c134f42c84860de",
  "docs/shots/map-phone-dark.webp 89366a1aea6ed692131b6d226679c613f85bc75a",
  "docs/shots/map-phone.webp 1d09a0728046f9b85740cd5969bcd2d5c3a30127",
  "docs/shots/meet-phone.webp e340581cc4f677b9ff92236363e2b9b4a0c1f4ea",
  "docs/shots/offline-still.webp d593a37afa8e824913c7377ae3dc43f8002cbe00",
  "docs/shots/offline.webp 4e10e5bdb5ae713b60a7f8ce5444451ea1460ac8",
  "docs/shots/one-sentence.webp df05bf2ce5f409d3a9c3e2f5fcbcc69c8491100c",
  "docs/shots/restore-still.webp be1d9a6652c7d380d66f1870a0eacb7ecf410f71",
  "docs/shots/restore.webp 1127309351867567084d8e22be4bc2d7eacfbd6f",
  "docs/shots/setup.webp a16b4d8c5ce88542e07cee658463ab45ec76ac9f",
  "docs/shots/tour-still.webp 0ad521c636569e123e2ae9ca4f1a36f708752977",
  "docs/shots/tour.mp4 4856c44096232ca023466a635a350a0d2513d0ea",
  "static/shot-list.webp 673567394b8122a3e3e2bebe80a92b0ccd7c5728",
  "static/shot-map.webp 4e49a48bc6819feeb0c8671543b44b74995dcc85",
  "docs/shots/add-place-still.webp 17651458710fe761704909162334622a52a9c725",
  "docs/shots/add-place.webp 5fa94a37d0ca237790c37dfaa9cdb9001c2f4324",
  "docs/shots/admin-phone.webp 779785cd7fbd0b0e7e0386a4f66b26dcadc5a315",
  "docs/shots/claude-still.webp adc2586d1730e2dc6a3834ea63c54e30c65edfed",
  "docs/shots/claude.webp 5075fb2ef5acb4f184048b19428c6d9a43babec2",
  "docs/shots/code-phone.webp dc3ecbdc477b16c498995dd4bf25d34baed37e8c",
  "docs/shots/filters-phone.webp 114695195754de1c460cc7b6616798b4e0727e63",
  "docs/shots/first-trip-still.webp e2b79e6edd04037284db7b9817c78ce0675ecd6b",
  "docs/shots/first-trip.webp a71d924e24cf449b84290abc843dd668c7f512bd",
  "docs/shots/hike-phone.webp 3a70ca691c6362b256b1033cef6669d0fc3b9423",
  "docs/shots/hike-place.webp a68faa4af454c6f4009d9fd008807a1c652b49f2",
  "docs/shots/home-phone.webp 0fa6537ed5a73e61080c6e8091f47ae47581a8f0",
  "docs/shots/host-menu-phone.webp 0309dfc20ab223e5ac84b86262cfc22bcf4df5b5",
  "docs/shots/import-phone.webp 29eaf1504d5d3f38691d5ad6b2e9c64c92bb6de2",
  "docs/shots/invite-still.webp a6625e0090acfe321e031c479d524b8e27fcb3a9",
  "docs/shots/invite.webp 33d290e7680f3c84208480059a6b9d4b57bf7b4d",
  "docs/shots/join-phone.webp 5d5b2fbd1a40046b53dc93c28661e3de045f9677",
  "docs/shots/language-phone.webp da002248e130a67d247eea99e991a581ba3796dd",
  "docs/shots/list-phone.webp 69382382c5960aa324177b894daf6916fc6bdf54",
  "docs/shots/live-still.webp 9296279d99cf971c0b48101777763c8181c66d22",
  "docs/shots/live.webp 2160d7c7bcabbb7ea71377c7198d59cd4ec2f719",
  "docs/shots/map-laptop.webp 04304ccaf166ed4902336a0601a9bc951d459997",
  "docs/shots/map-phone-dark.webp fc41407b382d3f04561acf3d8a5193d4941f65e3",
  "docs/shots/map-phone.webp e2eac2178ad056fff923cd20ad8190426a3a38f6",
  "docs/shots/meet-phone.webp 4ca71dd50e1b3250f1364c23cf98ebec7ec8e771",
  "docs/shots/offline-still.webp 3f4dbd46cb100ae9729b524816f2e7a7f3c72402",
  "docs/shots/offline.webp 3e5fb6dcd20df9eac684d66120c309a9444cbb80",
  "docs/shots/place-phone.webp bb349ec598321e05eb83221099f077bc31d41c12",
  "docs/shots/restore-still.webp abd6e075d7dad366e2c9b66841819fc47de0ffb6",
  "docs/shots/restore.webp 5483265ea73336e02b0d7258eabe58620691aa95",
  "docs/shots/settings-phone.webp 79e7f4e86092708dc0fa86442ff60d80ee13925a",
  "docs/shots/setup-still.webp f75e9c9b4ba868af9eade030c71b15afd4ee939b",
  "docs/shots/setup-terminal-still.webp 2d75e78563db53e5b45eb20b85028fee381c9a70",
  "docs/shots/setup-terminal.webp 5ce13056d773bb14667f3281f39baec11ad1fbde",
  "docs/shots/setup.webp a95ed815fd69a802a70992879b468211a411e77c",
  "docs/shots/shape-phone.webp dc684c2afbe3a2bd9aa679998f5568a073a7d2a2",
  "docs/shots/tour-still.webp 43f91f41ab28b4878d1859da1fa78ca587503df6",
  "docs/shots/tour.mp4 8a8d601b34cb18170bfbab6a5e8b5ff755cc9884",
  "static/shot-list.webp f9d7ef509943df3abea8fbb0eb8b834cf55a7d57",
  "static/shot-map.webp d0b447870396bda32fb4e0789097aca6d9bb33b5",
  "static/shot-place.webp 9abae984350e46a942bc8610203a8b6a65a897bc",
  "docs/shots/host-menu-phone.webp aac948648af7192673082859785a1f5b82aca3e5",
  "docs/shots/claude-still.webp b98019bfe1eff21c22ef8e0172b70c5210ed1ffa",
  "docs/shots/claude.webp 4d74c07d1b5ea5b453302f61a45ba42ba646cefd",
  "docs/shots/code-phone.webp 7fec4e0443333476a3041e3707a94e58dec72d96",
  "docs/shots/hike-phone.webp 0deb4de8230257f94b5a285eed495c3e76470353",
  "docs/shots/hike-place.webp 377033185900573712a4c8411130653dba6ad0c1",
  "docs/shots/home-phone.webp 659d1908a4d9144be617a581a8570207f5bca20e",
  "docs/shots/invite-phone.webp eb92ef41e33bf618c61030140eebce07e8bdc85e",
  "docs/shots/list-phone.webp 13b5b6df0319fc116d91b0356ca6a8167aa61491",
  "docs/shots/live-still.webp 48d7d8da8f571f54f55cc502b57f6e1e8022f6e2",
  "docs/shots/live.gif 2daf10751436a0117c1338b237377023bcfad7a9",
  "docs/shots/map-laptop.webp 06ba39c257d379c62a135db8b3d5d749836d811a",
  "docs/shots/map-phone-dark.webp 3f724ef78d7e40400937f7ca46636163cedd3f9e",
  "docs/shots/map-phone.webp 8626e1b90e9fe9ef5a43a2698003d7cf06a39e03",
  "docs/shots/new-trip-kind.webp 521f0fb7ec27431eb5519ea76ee951c0636a5d28",
  "docs/shots/offline-phone.webp 42fa27b18257a90d86e8074a82a284239d8c672a",
  "docs/shots/place-phone.webp f040d3bf85df18c778b21f9bcc8d8165c7d24964",
  "static/shot-map.webp 0808d61dde2b5f67f43083ee0734ce8a54b0d148",
  "static/shot-list.webp 04cb8b7efe5f637b03b9f63f3dd63ce6bc73aae2",
  "static/shot-place.webp a0f30d9daa0ff2fbc7ce7979605f0f5ab246910c",
  "docs/shots/list-phone.webp 1d7c2e98bd0bab315986ebf8d41cefb2fe6a930a",
  "docs/shots/hike-place.webp b6ba46a36132a78b3a7f606cdc743955689143cb",
  "docs/shots/live-still.webp e2432166eed45a2cbc292e9c8e1c075f5cb7eb64",
  "docs/shots/live.gif dfda359c8d4f2ff79c07420864203d00ec4cacde",
  "docs/shots/map-laptop.webp 1f1331249a67ef866e2e4f68641f526c46bbf41c",
  "docs/shots/place-phone.webp 7eea2066be45fc6d910589eabff9ab455191673c",
  "docs/brand/tripo-3d.gif f69935fb8cc068fde4c202383550411e2c10585f",
  "static/favicon-32.png 58f15571b4e450eda4eab2532e066c2358fb2814",
  "static/favicon.svg 2c262fe3553ff8145e34945cdec7f2f042e8cc1e",
  "static/icon-180.png 729774afca52897042638a218d1a7e2893d7b710",
  "static/icon-192.png 7ac094fbe84d0cae06b4c7789a6308e1ac4614e0",
  "static/icon-192.png 5a086b62b63f1afba49d26480c677f4e2e5d8a17",
  "static/icon-512.png 92746ef36569f70e84659cf51b96dc203f1aae6c",
  "static/icon-512.png 86545cd72d1bfc539ddae4d765d947fb2a1f689b",
  "static/icon-maskable-512.png 53aca01ba8c7f28b01f140062b8c18cf0e1990f4",
  "docs/shots/day-phone.webp 1abe0cf2ff62d44450656e48489f5f7848ea0a5f",
  "docs/shots/day-phone.webp 8242d1d9547972adad7d256b085ff120f4ae6c60",
  "docs/shots/filters-phone.webp 7938649ef62ef42eedcc9cd553fabffd66c88d04",
  "docs/shots/hike-phone.webp 674582ab4fe75da435a5b482429e6df9664bc54d",
  "docs/shots/join-phone.webp 54e45d6091f2059b60f9d85bea3a6b316d3d2343",
  "docs/shots/list-phone.webp fcdb77c54660442254eab6d77ae413a5469489d1",
  "docs/shots/map-laptop.webp d5d1f43c24dd41c3514942b6abe712e89f4861ce",
  "docs/shots/map-laptop.webp 7467d9ed320f86bbce7ddcf8c900c7421de2bf48",
  "docs/shots/map-phone-dark.webp 093dbc1ba0c68769e37b5958c3ff20c9ae82b0a2",
  "docs/shots/map-phone-dark.webp 9b88ea5e97ef81bdffb7989edb12c714f30b7835",
  "docs/shots/map-phone.webp 325ee3f1e9f844b301ed517fd2d949f60979792c",
  "docs/shots/place-phone.webp 159e6bbea3153c795f6f5aa3b4f6590db66a21a5",
  "docs/shots/restore-still.webp 718f66c8c9e52b9582716455c4b5977927fa02f3",
  "docs/shots/restore.webp 7234bb34352b843082cd6457c2d0e3840fb21c00",
  "static/shot-list.webp ccfeda50a61996ff6cc81bc1e45c173665e87df7",
  "static/shot-map.webp f314c02031724e9b8d9bbbbf48c7766554996ed6",
  "static/shot-place.webp f278e09db9107c212fadf82ff643b4412943971e",
  "docs/shots/live-still.webp 82eee48cc4cdb394f77ca9af70e77037aee3c4bf",
  "docs/shots/live.webp 75524d15b4360be563e52750abc9f90b8af05be8",
  "docs/shots/offline-still.webp ba4fa81417455923d7ab424e509707e90cadb36e",
  "docs/shots/offline.webp 773aeede2ae5b04d1f9ba2bbc80aaa6060385867",
  "docs/shots/tour-still.webp a48600873d6257aa2c1de5a048853fd5aa59e1e7",
  "docs/shots/tour.mp4 c0260aeaa5894c5f48f9864986bc15ac9ccbc708",
  // 30 December 2026: with the words the app has now
  "docs/shots/add-place-still.webp 939f781386c5400120625e17adb750df6cd3bef6",
  "docs/shots/add-place.webp 7ee4722166c84642d70f13feea1ec419af68efb3",
  "docs/shots/admin-phone.webp 207d405603033869d7cb65669f10c3df30692f8a",
  "docs/shots/claude-still.webp 88563956664435b027a56997926643b17973953b",
  "docs/shots/claude.webp da30871cf89bfb12e66a0a0086ce200ef60537e7",
  "docs/shots/code-phone.webp 1076fcd3ca758aa162a01a03b88abccaeeda7828",
  "docs/shots/day-phone.webp 9a73336bf1145b5490f995f8661f9354b4c5f58a",
  "docs/shots/filters-phone.webp 577ffeb87fe367ad77da35c2132d701d34c1c51c",
  "docs/shots/hike-phone.webp 3bd64a0f9104131414235021153b57c7deb6332f",
  "docs/shots/hike-place.webp b0509d17858dd6c1ae46feca38668f6def9983f6",
  "docs/shots/home-phone.webp a0e32bdef6adad80ace783e56162a3d94fe2f7d0",
  "docs/shots/invite-still.webp 6b76c0f9140c4212afa16f892a3203156643599b",
  "docs/shots/invite.webp a047ba4294a005cfbdaddf41e6d1346a60da776d",
  "docs/shots/list-phone.webp c063c401eb1de42ba16221731bf0f6c9323b4300",
  "docs/shots/meet-phone.webp 24b70ac630534c5a925c85abc6f3bae5de65af79",
  "docs/shots/place-phone.webp b769f00b3bfafdd9d5ef6337419592f247b61f3d",
  "docs/shots/restore-still.webp b6d6a31acb1856b9005db26cc2f22b4b76d83f0c",
  "docs/shots/restore.webp 2ed89f0ba6397090d249d9989380c4220d43d440",
  "docs/shots/settings-phone.webp a692e548ae30c7fc818d4e730043fc95c6a70da3",
  "static/shot-list.webp 18908c44292164e1f10f14e77d7f229c297fa230",
  "static/shot-place.webp e037c75298fd4a8eb4f3dc509c330ce5c75aad5a",
]);
const MAX_DOCS_MB = 9;
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|avif|heic|heif|bmp|tiff?|ico|svg|mp4|m4v|mov|webm)$/i;
const NOREPLY = /^([^@]+@users\.noreply\.github\.com|noreply@github\.com|noreply@anthropic\.com)$/i;

const cwd = process.argv[2] || new URL("..", import.meta.url);
const git = (args, input) => execFileSync("git", args, { cwd, input, maxBuffer: 1 << 30 });
const lines = (args) => git(args).toString("utf8").split("\0").filter(Boolean);

if (git(["rev-parse", "--is-shallow-repository"]).toString().trim() === "true") {
  console.error("check-repo needs the whole history (CI: fetch-depth: 0)");
  process.exit(1);
}

const bad = []; // what is wrong, one line each

/** Every file version there ever was, plus what is staged now. versions: blob id → the paths it had; staged: path → blob id. */
function readVersions() {
  const versions = new Map();
  const add = (id, path) => {
    if (!versions.has(id)) versions.set(id, new Set());
    versions.get(id).add(path);
  };
  // --raw -z: ":<modes> <old id> <new id> <status>" and then the path, as two entries. -m: merges against each parent.
  const raw = lines(["log", "--all", "-m", "--no-renames", "--root", "--raw", "--no-abbrev", "-z", "--format="]);
  for (let i = 0; i < raw.length; i++) {
    const [, mode, id] = /^\n?:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) /.exec(raw[i]) || [];
    if (!mode) continue;
    const path = raw[++i];
    if (mode.startsWith("100") || mode === "120000") add(id, path); // files and links (not deletions or submodules)
  }
  const staged = new Map();
  for (const line of lines(["ls-files", "-s", "-z"])) {
    const [, mode, id, path] = /^(\d+) ([0-9a-f]+) \d\t([\s\S]*)$/.exec(line) || [];
    if (!mode || mode === "160000") continue; // (a submodule)
    add(id, path);
    staged.set(path, id);
  }
  return { versions, staged };
}

/** Is it a picture or a video, by its first bytes? */
function looksLikeImage(bytes) {
  const hex = bytes.subarray(0, 4).toString("hex");
  const text = (from, to) => bytes.subarray(from, to).toString("latin1");
  return (
    hex === "89504e47" || // PNG
    hex.startsWith("ffd8ff") || // JPEG
    hex === "49492a00" || // TIFF, in its two byte orders
    hex === "4d4d002a" ||
    hex === "1a45dfa3" || // WebM
    text(0, 4) === "GIF8" ||
    (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") ||
    text(4, 8) === "ftyp" // MP4 and MOV, HEIC, AVIF
  );
}

/** The content of each blob, one after another: [id, bytes]. */
function* contents(ids) {
  // cat-file --batch answers "<id> blob <size>\n<bytes>\n" for each id.
  const out = git(["cat-file", "--batch"], ids.join("\n") + "\n");
  for (let at = 0; at < out.length;) {
    const lineEnd = out.indexOf(10, at);
    const [id, type, size] = out.toString("latin1", at, lineEnd).split(" ");
    if (type !== "blob") throw new Error(`git cat-file: ${id} ${type}`);
    const bytesEnd = lineEnd + 1 + Number(size);
    yield [id, out.subarray(lineEnd + 1, bytesEnd)];
    at = bytesEnd + 1;
  }
}

/** 1 and 2: only listed images, and those in docs/ not too heavy together. */
function checkImages({ versions, staged }) {
  let bytesInDocs = 0;
  for (const [id, bytes] of contents([...versions.keys()])) {
    const isImage = looksLikeImage(bytes);
    for (const path of versions.get(id)) {
      if (!isImage && !IMAGE_NAME.test(path)) continue;
      if (path.startsWith("docs/") && staged.get(path) === id) bytesInDocs += bytes.length;
      if (!IMAGES.has(`${path} ${id}`)) bad.push(`image not on the list: "${path} ${id}"`);
    }
  }
  if (bytesInDocs > MAX_DOCS_MB * 1e6)
    bad.push(`the pictures in docs/ are ${(bytesInDocs / 1e6).toFixed(1)} MB together: at most ${MAX_DOCS_MB}`);
}

/** 3: the addresses in commits and tags. They are not printed: CI logs are public. Gives how many commits there are. */
function checkAddresses() {
  const textLines = (args) => git(args).toString().split("\n").filter(Boolean);
  const commits = textLines(["log", "--all", "--format=%h%x09%ae%x09%ce"]);
  for (const line of commits) {
    const [commit, author, committer] = line.split("\t");
    if (!NOREPLY.test(author)) bad.push(`commit ${commit}: the author address is not a noreply one`);
    if (!NOREPLY.test(committer)) bad.push(`commit ${commit}: the committer address is not a noreply one`);
  }
  for (const line of textLines(["for-each-ref", "--format=%(refname)%09%(taggeremail)", "refs/tags"])) {
    const [ref, email] = line.split("\t");
    if (email && !NOREPLY.test(email.replace(/^<|>$/g, "")))
      bad.push(`${ref}: the tagger address is not a noreply one`);
  }
  return commits.length;
}

const found = readVersions();
checkImages(found);
const commits = checkAddresses();
if (bad.length) {
  console.error(bad.join("\n"));
  process.exit(1);
}
console.log(`check-repo: ${found.versions.size} file versions, ${commits} commits, all fine`);
