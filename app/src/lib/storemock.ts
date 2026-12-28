// Browser preview only: a small pretend store, so the Store pages can be developed and photographed
// without the Obsydyn app. Real game numbers, so their pictures come from Steam's picture servers.
import type { Compare, FreeGame, Rich, StoreDetails, StoreItem, StoreSection, Reviews, WishNow } from './api'

// appid, title, price in cents, discount %, genres, user rating %, players now, release (days ago; negative = coming)
const G: [number, string, number, number, string, number, number, number][] = [
  [1145360, 'Hades', 2499, 0, 'Action,Indie,RPG', 98, 31000, 1800],
  [1091500, 'Cyberpunk 2077', 5999, 65, 'Action,RPG', 87, 80000, 1500],
  [1245620, 'ELDEN RING', 5999, 0, 'Action,RPG', 92, 250000, 1400],
  [1086940, "Baldur's Gate 3", 5999, 0, 'RPG,Strategy', 96, 140000, 1000],
  [367520, 'Hollow Knight', 1479, 50, 'Action,Indie', 97, 9000, 3000],
  [413150, 'Stardew Valley', 1399, 0, 'Indie,Simulation,RPG', 98, 60000, 3200],
  [620, 'Portal 2', 969, 75, 'Action,Adventure', 98, 4000, 5000],
  [105600, 'Terraria', 999, 0, 'Action,Adventure,Indie', 97, 38000, 5200],
  [504230, 'Celeste', 1999, 75, 'Indie,Adventure', 97, 2500, 2900],
  [1794680, 'Vampire Survivors', 499, 0, 'Action,Indie', 97, 22000, 1200],
  [632360, 'Risk of Rain 2', 2499, 60, 'Action,Indie', 94, 12000, 2000],
  [1174180, 'Red Dead Redemption 2', 5999, 67, 'Action,Adventure', 91, 33000, 1800],
  [1030300, 'Hollow Knight: Silksong', 2000, 0, 'Action,Indie,Adventure', 94, 70000, 400],
  [892970, 'Valheim', 1999, 25, 'Adventure,Indie,Simulation', 95, 30000, 2000],
  [1593500, 'God of War', 4999, 40, 'Action,Adventure', 96, 15000, 1400],
  [1659420, 'UNCHARTED: Legacy of Thieves', 4999, 50, 'Action,Adventure', 85, 2000, 1200],
  [1888930, 'The Last of Us Part I', 5999, 30, 'Action,Adventure', 79, 3000, 1300],
  [1868140, 'DAVE THE DIVER', 1999, 0, 'Indie,Adventure,Simulation', 97, 9000, 900],
  [1623730, 'Palworld', 2999, 0, 'Adventure,Simulation', 90, 70000, 700],
  [1966720, 'Lethal Company', 949, 0, 'Indie,Action', 97, 20000, 800],
  [2358720, 'Black Myth: Wukong', 5999, 20, 'Action,RPG', 95, 40000, 600],
  [1850570, 'DEATH STRANDING DIRECTOR’S CUT', 3999, 66, 'Action,Adventure', 88, 3000, 1200],
  [2050650, 'Resident Evil 4', 3999, 50, 'Action,Adventure', 96, 12000, 1000],
  [1817070, 'Marvel’s Spider-Man Remastered', 5999, 33, 'Action,Adventure', 93, 8000, 1500],
  [1190460, 'DEATH STRANDING 2', 6999, 0, 'Action,Adventure', 0, 0, -45],
  [2054970, 'Dune: Awakening', 4999, 0, 'RPG,Massively Multiplayer', 0, 0, -30],
]
const SHOTS: Record<number, string[]> = {
  1145360: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_c0fed447426b69981cf1721756acf75369801b31.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_8a9f0953e8a014bd3df2789c2835cb787cd3764d.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_68300459a8c3daacb2ec687adcdbf4442fcc4f47.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_bcb499a0dd001f4101823f99ec5094d2872ba6ee.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1145360/ss_8e07e477fa7ff2f88c8984bc89b9652a655da0e9.1920x1080.jpg"],
  1091500: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/ss_2f649b68d579bf87011487d29bc4ccbfdd97d34f.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/900f9bda156599fcd235f08ffb64667f9baa1afe/ss_900f9bda156599fcd235f08ffb64667f9baa1afe.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/f678ed77c2fe7060ac9c64e32e1472e3ec3ab7dc/ss_f678ed77c2fe7060ac9c64e32e1472e3ec3ab7dc.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/0ed9487e305983d60646ba163a3d8970efb6b347/ss_0ed9487e305983d60646ba163a3d8970efb6b347.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/ss_0e64170751e1ae20ff8fdb7001a8892fd48260e7.1920x1080.jpg"],
  1245620: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/ss_943bf6fe62352757d9070c1d33e50b92fe8539f1.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/ss_dcdac9e4b26ac0ee5248bfd2967d764fd00cdb42.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/ss_3c41384a24d86dddd58a8f61db77f9dc0bfda8b5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/ss_e0316c76f8197405c1312d072b84331dd735d60b.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/ss_ef61b771ee6b269b1f0cb484233e07a0bfb5f81b.1920x1080.jpg"],
  367520: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/367520/ss_5384f9f8b96a0b9934b2bc35a4058376211636d2.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/367520/ss_d5b6edd94e77ba6db31c44d8a3c09d807ab27751.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/367520/ss_a81e4231cc8d55f58b51a4a938898af46503cae5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/367520/ss_62e10cf506d461e11e050457b08aa0e2a1c078d0.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/367520/ss_bd76bd88bc5334ee56ae3d5f0d8dec4455e8e3b8.1920x1080.jpg"],
  413150: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/ss_b887651a93b0525739049eb4194f633de2df75be.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/ss_9ac899fe2cda15d48b0549bba77ef8c4a090a71c.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/ss_4fa0866709ede3753fdf2745349b528d5e8c4054.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/ss_d836f0a5b0447fb6a2bdb0a6ac5f954949d3c41e.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/413150/ss_10628b4a811c0a925a1433d4323f78c7017dbbe4.1920x1080.jpg"],
  620: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/ss_f3f6787d74739d3b2ec8a484b5c994b3d31ef325.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/ss_6a4f5afdaa98402de9cf0b59fed27bab3256a6f4.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/ss_0cdd90fafc160b52d08b303d205f9fd4e83cf164.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/ss_ec35a739b4b33270eb170d9e561c5b016cba50a6.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/ss_3d13161104a04603a0524536770c5f74626db4c0.1920x1080.jpg"],
  105600: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/ss_8c03886f214d2108cafca13845533eaa3d87d83f.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/ss_ae168a00ab08104ba266dc30232654d4b3c919e5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/ss_9edd98caaf9357c2f40758f354475a56e356e8b0.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/ss_75ea9a7e39eb34b40efa1e6dfd2536098dc4734b.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/105600/ss_782374517c1792debd74d24856203b876eba3a5d.1920x1080.jpg"],
  504230: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/ss_1ad297c2044cdcf450ee83e56350cafb590da755.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/ss_03bfe6bd5ddac7f747c8d2aa1a4f82cfd53c6dcb.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/ss_4b0f0222341b64a37114033aca9994551f27c161.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/ss_1012b11ad364ad6c138a25a654108de28de56c5f.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/504230/ss_832ef0f27c3d6efdaa4b5d1cc896dce0999bc9e8.1920x1080.jpg"],
  1794680: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1794680/ss_6c55afe36be2a7784bf18cb9b3218321ae2d10e5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1794680/ss_6105ad3d6af52593c31d915bf39e91512611ea8e.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1794680/ss_054159adc52856d066d48bda02866da524c43439.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1794680/ss_01ec75b8055dbaa6895a0be127508ff569917a1e.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1794680/ss_bf22b444801d96026863fcf284f9f93441354035.1920x1080.jpg"],
  632360: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/632360/ss_2bb49071317f7b241a527cf6e7aabd2cb6af055b.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/632360/ss_a3f57f281813cb51cb5d919701470acb962ff297.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/632360/ss_328d6fcb223f848c2a1047bb86702c4175d92317.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/632360/ss_dc777b5c583794c99440b196cd1d26884fb1720b.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/632360/ss_0377ff24b4d60db6a38ddc0824b7f308890b9231.1920x1080.jpg"],
  1174180: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/ss_66b553f4c209476d3e4ce25fa4714002cc914c4f.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/ss_bac60bacbf5da8945103648c08d27d5e202444ca.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/ss_668dafe477743f8b50b818d5bbfcec669e9ba93e.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/ss_4ce07ae360b166f0f650e9a895a3b4b7bf15e34f.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/ss_d1a8f5a69155c3186c65d1da90491fcfd43663d9.1920x1080.jpg"],
  1030300: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/26950369fe4b03c2268620eb9815c8a246aa0b06/ss_26950369fe4b03c2268620eb9815c8a246aa0b06.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/09ccaa6c16f158f9df8298feb5d196098506a028/ss_09ccaa6c16f158f9df8298feb5d196098506a028.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/d1a893ec6357b347a55ed929833ba793b57a79d2/ss_d1a893ec6357b347a55ed929833ba793b57a79d2.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/856e33e755a0b9a785c645d116036516ea08812b/ss_856e33e755a0b9a785c645d116036516ea08812b.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/8e09f2b2eedd3fa9b4479dd5c26d8bdf60562478/ss_8e09f2b2eedd3fa9b4479dd5c26d8bdf60562478.1920x1080.jpg"],
  892970: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/892970/5a31353178f635b67f0c8720ebb8a1a95b637276/ss_5a31353178f635b67f0c8720ebb8a1a95b637276.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/892970/bc7c361dab1780543a3ceca50c8fba831e5bc8db/ss_bc7c361dab1780543a3ceca50c8fba831e5bc8db.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/892970/ss_a600a7d4ca954543e22f571a9629521a13f82143.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/892970/f7a47b4bd150ce1a2c6ec88f7d79fd57e7c538c8/ss_f7a47b4bd150ce1a2c6ec88f7d79fd57e7c538c8.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/892970/ss_cd0262c5abf8a90ee5e1059acafc5a92b6be0e73.1920x1080.jpg"],
  1593500: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1593500/ss_6eccc970b5de2943546d93d319be1b5c0618f21b.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1593500/ss_f1bff24d3967a21d303d95e11ed892e3d9113057.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1593500/ss_3670ba72c7e3e9c3c3225547ef2c1053504e62b8.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1593500/ss_93a3ca63aa2cd8c675bbb6430324ee3f2d44b845.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1593500/ss_1bd99270dcbd4ff9fe9c94b0d9c8ffc50ebb42c7.1920x1080.jpg"],
  1659420: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1659420/e59420593825cddd6c5718561b1ffa44d4086f4d/ss_e59420593825cddd6c5718561b1ffa44d4086f4d.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1659420/1bb804eb1e1ac1b23840c977586c8f9c2c0393a8/ss_1bb804eb1e1ac1b23840c977586c8f9c2c0393a8.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1659420/074469c3a7070c2a821ae984705276028ebf34c2/ss_074469c3a7070c2a821ae984705276028ebf34c2.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1659420/f2571b7c3de0eaffdee86191b70840c958cc1354/ss_f2571b7c3de0eaffdee86191b70840c958cc1354.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1659420/2bf8a52b2f2e9915e5042182f7c389d2d1ceff8e/ss_2bf8a52b2f2e9915e5042182f7c389d2d1ceff8e.1920x1080.jpg"],
  1888930: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1888930/ss_3f1805ecddafacee7f61f87cb8e4624435a83ee3.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1888930/ss_89fffc2857dcae29dee2a09f1be33d745610e19d.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1888930/ss_8cd55ab975b2e47f4d4d9a0da4ae6948040ef807.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1888930/ss_f4829000d3677a9b5b2f234482a7deff12b31ac9.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1888930/ss_3bed642215856b863799884f6f11671a1ef014d4.1920x1080.jpg"],
  1868140: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1868140/ss_7c86a17d545b6260ecdcfdd62622e49dcc9011bd.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1868140/ss_783e1f6c2d4c358fb494d055c47c0e888922abd5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1868140/ss_6eac5a3b59e181d1ffa26757b041be521bfe1779.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1868140/ss_bc9150385c6fcd41ac7195be36597469f54a792c.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1868140/ss_3a459e9ea8b54c3864379fcad38bff3ae7fe4e8c.1920x1080.jpg"],
  1623730: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/ss_f81b7c4f20be3b99f76a1415c4cdb9b444c99b97.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/648ed4266fc18f413292292741304ef648421c55/ss_648ed4266fc18f413292292741304ef648421c55.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/ss_b3cea7c9f04a67d784d4c6a0c157a11d6268b189.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/cd7b46028d10c21db8fc8217192094d309efcebc/ss_cd7b46028d10c21db8fc8217192094d309efcebc.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1623730/ss_06e27c15c7b4b10233c937b887cf6a6925c83009.1920x1080.jpg"],
  1966720: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1966720/ss_78075e9a94675823024f12fce9d69b243cca94f8.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1966720/ss_51860be59845771c01a3a4d9ab1ebf773f16fef5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1966720/ss_08fa3ef83b6eb70313119096f82285fa411f02e5.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1966720/ss_568d97dfa9d8d3128157d84c9437030ccc1011b0.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1966720/ss_e07f1d6ee90e3669118096dab1fe52c20ec6ce10.1920x1080.jpg"],
  2358720: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/ss_86c4b7462bba219a0d0b89931a35812b9f188976.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/ss_d9391ab31a4d15dddf7ba4949bfa44f5d9170580.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/ss_524a39da392ee83dde091033562bc719d46b5838.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/ss_968bbc9caceb7d798bd0c393e1e9b4c44ed6d835.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2358720/ss_415397426d4c939ebb8a93ac66831f28ee7199be.1920x1080.jpg"],
  1850570: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1850570/ss_f64a1140651ff5af30eb63bb6e5b41753d00a98e.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1850570/ss_4b6d7d010d1701b2b57bf8ef1b4975a04b3d632f.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1850570/ss_bc8812817c074772822c1d1e8a6b016983cf05e8.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1850570/ss_d47bde2e349606b3ef1f641e2d8fb7ccf1adba77.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1850570/ss_8f0a2b1f6ea6da05c53f802034e08cbe92aaccab.1920x1080.jpg"],
  2050650: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2050650/ss_59d1b19964cc532213df92c8287b75a0bffeb33c.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2050650/ss_ab807f8ad9e968a620777caf483cb6020367b9ee.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2050650/ss_0442f7fb4327d79802c2db8ea8d23d228a28d896.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2050650/ss_69810f4cd155912fdfdd21da70181df7d454c874.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2050650/ss_0596bac955340495562f3ff2538756ebd9a7f073.1920x1080.jpg"],
  1817070: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1817070/ss_dfe778bf6d66e952e4acd4e1f926f7615b609ddf.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1817070/ss_427677cf78195df94702f0a963cd9eaeb9d8935a.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1817070/ss_dfba6f2477bfa42be69ddfdffbd421d3943d20bf.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1817070/ss_5b5448df07bc74ba236f2c007fd0ec19cc1d22b6.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1817070/ss_ad14a7daa190cb150fbb070afc70bc64d66a5e2e.1920x1080.jpg"],
  2054970: ["https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2054970/ss_f419f8b6577558b40ce8c384f4bfaabbf44c8a8e.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2054970/ss_084be4d2bf3c7365c2b684c4b5578a1ad8deefac.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2054970/ss_037861574d85abdfb8908204e446544abd92effe.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2054970/ss_ef263c112e274dc73a4bb00596aee1ebfc2b0ed8.1920x1080.jpg", "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2054970/ss_8979e7af203f7405845f76ffa73749d924540e97.1920x1080.jpg"],
}
const eur = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') + ' €' : 'Free')
const cdn = (id: number, f: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/${f}`
const item = (g: (typeof G)[number], tag = ''): Rich => {
  const [id, title, c, off, genres, rating, pop, ago] = g
  const cents = off ? Math.round((c * (100 - off)) / 100) : c
  return { id: 'steam:' + id, title, sub: 'Steam', store: 'Steam', img: cdn(id, 'header.jpg'), small: cdn(id, 'capsule_184x69.jpg'), hero: cdn(id, 'library_hero.jpg'), url: 'https://store.steampowered.com/app/' + id, price: ago < 0 ? 'Soon' : eur(cents), was: off ? eur(c) : '', tag: off ? '-' + off + '%' : tag || (ago < 0 ? 'Soon' : ''), cents: ago < 0 ? 0 : cents, off, linux: genres.includes('Indie'), pad: rating > 0, score: rating ? rating - 8 : 0, rating, pop, release: Math.round(Date.now() / 1000 - ago * 86400) }
}
const byId = (id: string) => G.find(g => 'steam:' + g[0] === id)

function feed(): StoreSection[] {
  return [
    { name: 'On sale', items: G.filter(g => g[3] > 0).sort((a, b) => b[3] - a[3]).map(g => item(g)) },
    { name: 'Top sellers', items: [...G].filter(g => g[7] >= 0).sort((a, b) => b[6] - a[6]).slice(0, 14).map(g => item(g)) },
    { name: 'New releases', items: G.filter(g => g[7] >= 0 && g[7] < 1000).map(g => item(g, 'New')) },
    { name: 'Coming soon', items: G.filter(g => g[7] < 0).map(g => item(g, 'Soon')) },
  ]
}

const FREE: FreeGame[] = [
  { id: 'epic:lantern', title: 'Lantern Fields', sub: 'Free until 2026-12-18', store: 'Epic', img: '', url: 'https://store.epicgames.com/en-US/p/lantern-fields', when: 'now' },
  { id: 'epic:iron', title: 'Iron Tide', sub: 'Free until 2026-12-18', store: 'Epic', img: '', url: 'https://store.epicgames.com/en-US/p/iron-tide', when: 'now' },
  { id: 'epic:frost', title: 'Frost Line', sub: 'Free from 2026-12-18', store: 'Epic', img: '', url: 'https://store.epicgames.com/en-US/p/frost-line', when: 'soon' },
  { id: 'steam:' + 440, title: 'Team Fortress 2', sub: 'Free to play', store: 'Steam', img: cdn(440, 'header.jpg'), url: 'https://store.steampowered.com/app/440', when: 'now' },
  { id: 'steam:' + 570, title: 'Dota 2', sub: 'Free to play', store: 'Steam', img: cdn(570, 'header.jpg'), url: 'https://store.steampowered.com/app/570', when: 'now' },
]
const MORE: FreeGame[] = [{ id: 'cs:9001', title: 'Night Courier', sub: 'Free on GOG', store: 'GOG', img: '', url: 'https://www.gog.com/', when: 'now' }]

function other(term = ''): Rich[] {
  const t = term.toLowerCase()
  return G.filter(g => g[7] >= 0 && g[3] > 0 && g[1].toLowerCase().includes(t)).slice(0, 12).map((g, i) => {
    const it = item(g)
    const store = ['GOG', 'Humble Store', 'Fanatical', 'Epic'][i % 4]
    const cents = Math.round(it.cents! * 0.82 * 1.08)
    return { ...it, id: 'cs:' + (7000 + i), sub: store, store, price: '$' + (cents / 100).toFixed(2), was: '$' + (g[2] / 100 * 1.08).toFixed(2), cents, url: 'https://www.cheapshark.com/' }
  })
}

const ABOUT: Record<string, string> = {
  Action: 'Fast, precise combat that rewards patience and a steady hand. Learn each enemy, find your own way through it, and come back stronger every time you fall.',
  RPG: 'A big world, a party that grows with you and choices that stay with you. Build the character you want and see where the story goes.',
  Indie: 'A small team, a clear idea and a lot of care. Quick to learn, hard to put down.',
  Adventure: 'Explore at your own pace: quiet places, strange people and a story told as much by the world as by its words.',
}

/** Demo games exist only when a test asks for them (localStorage obsydyn.mock.store = 1). Otherwise the preview shows what a failed or offline store shows: nothing, and a Retry. */
const demo = () => typeof localStorage !== 'undefined' && localStorage.getItem('obsydyn.mock.store') === '1'

export function storeMock(cmd: string, a: Record<string, any>): unknown {
  if (!demo()) {
    if (cmd === 'store_details') return Promise.reject('The store needs the Obsydyn app')
    if (cmd === 'store_reviews') return null
    if (cmd === 'store_compare') return { game: '', steam_app: '', offers: [], lowest: '', lowest_cents: 0, lowest_when: 0, shots: [] } as Compare
    return []
  }
  switch (cmd) {
    case 'store_feed': return feed()
    case 'free_games': return FREE
    case 'store_free_more': return MORE
    case 'store_deals': return other(a.term)
    case 'store_search': {
      const t = String(a.term).toLowerCase()
      return G.filter(g => g[1].toLowerCase().includes(t)).map(g => item(g)).slice(0, 25) as StoreItem[]
    }
    case 'store_genre': return G.filter(g => g[4].split(',').includes(a.genre) && g[7] >= 0).sort((x, y) => y[6] - x[6]).map(g => item(g))
    case 'store_details': {
      const g = byId('steam:' + a.appid)
      if (!g) return Promise.reject('Steam has no page for this game')
      const it = item(g), genres = g[4].split(',')
      const d: StoreDetails = {
        about: ABOUT[genres[0]] + ' ' + (ABOUT[genres[1]] ?? ''), genres, developers: ['Studio North'], released: g[7] < 0 ? 'Coming soon' : new Date(Date.now() - g[7] * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        metacritic: g[5] ? g[5] - 8 : null, shots: SHOTS[g[0]] ?? [], thumbs: (SHOTS[g[0]] ?? []).map(f => f.replace('.1920x1080', '.600x338')), movie_thumb: null, achievements: 24 + (g[0] % 50), age: g[5] > 90 ? 'PEGI 16' : 'PEGI 12', dlc: g[0] % 3, trailer: (typeof location !== 'undefined' && location.search.includes('trailer')) ? 'https://cdn.akamai.steamstatic.com/steam/apps/256972298/movie480.mp4' : null, controller: g[5] ? 'full' : '', platforms: ['windows', ...(genres.includes('Indie') ? ['linux'] : [])],
        price: it.price, was: it.was, soon: g[7] < 0, cents: it.cents, off: g[3], modes: ['Single-player', ...(genres.includes('Indie') ? ['Co-op'] : [])],
      }
      return d
    }
    case 'store_reviews': {
      const g = byId('steam:' + a.appid)
      return g && g[5] ? ({ label: g[5] >= 95 ? 'Overwhelmingly Positive' : g[5] >= 80 ? 'Very Positive' : 'Mostly Positive', percent: g[5], total: 20000 + g[6] * 7 } as Reviews) : null
    }
    case 'store_compare': {
      const g = byId('steam:' + a.appid) ?? G.find(x => x[1] === a.title)
      if (!g) return { game: '', steam_app: '', offers: [], lowest: '', lowest_cents: 0, lowest_when: 0, shots: [] } as Compare
      const usd = (c: number) => '$' + (c / 100).toFixed(2)
      const base = Math.round(g[2] * 1.08), now = Math.round(base * (100 - g[3]) / 100)
      const LG: Record<string, number> = { GOG: 7, Fanatical: 15, Steam: 1, Epic: 25 }
      const mk = (store: string, cents: number) => ({ store, logo: `https://www.cheapshark.com/img/stores/logos/${LG[store] - 1}.png`, note: '', cur: 'USD', price: usd(cents), was: cents < base ? usd(base) : '', off: Math.round((1 - cents / base) * 100), cents, url: 'https://www.cheapshark.com/redirect?dealID=x' })
      const offers = [mk('GOG', Math.round(now * 0.92)), mk('Fanatical', Math.round(now * 0.95)), mk('Steam', now), mk('Epic', Math.round(base * 0.9))].sort((x, y) => x.cents - y.cents)
      return { game: '1', steam_app: String(g[0]), offers, lowest: usd(Math.round(now * 0.85)), lowest_cents: Math.round(now * 0.85), lowest_when: Math.round(Date.now() / 1000) - 86400 * 120, shots: [] } as Compare
    }
    case 'store_ig': {
      const g = G.find(x => x[1] === a.title)
      if (!g || g[7] < 0) return null
      const cents = Math.round(item(g).cents! * 0.78)
      return { store: 'Instant Gaming', logo: '', note: 'Key reseller', cur: 'EUR', price: eur(cents), was: '', off: 0, cents, url: 'https://www.instant-gaming.com/' }
    }
    case 'store_gamepass': return ['Hades', 'Palworld', 'Celeste', 'Vampire Survivors']
    case 'store_wish_check': {
      const drop = typeof localStorage !== 'undefined' && localStorage.getItem('obsydyn.mock.drop')
      return (a.items as { id: string; cents: number; soon: boolean }[]).map((it): WishNow => {
        const g = byId(it.id)
        const cents = g ? item(g).cents! : it.cents
        const now = drop ? Math.round(cents * 0.6) : cents
        const alert = it.cents > 0 && now < it.cents ? 'cheaper' : ''
        return { id: it.id, cents: now, was: g ? g[2] : now, off: g ? g[3] : 0, text: eur(now), soon: it.soon, alert }
      })
    }
  }
  return null
}
