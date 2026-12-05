# Changelog

## [0.5.0](https://github.com/SloppyBobbert/SudoFill/compare/sudofill-v0.4.0...sudofill-v0.5.0) (2026-12-05)


### Features

* **autofill:** add shadow DOM traversal, richer field aliases, multi-city data, and fill highlight ([88348f3](https://github.com/SloppyBobbert/SudoFill/commit/88348f3f0c90f57d0c505c2ad4e145280e606804))
* **autofill:** add undo autofill, sex radio support, MM/DD/YYYY DOB placeholders, and faster rescans ([fe2a925](https://github.com/SloppyBobbert/SudoFill/commit/fe2a925e77a65a7363077d5ecd20b2e8297afcd4))
* **autofill:** persist sticky session persona per active mailbox for multi-step signups ([1f953d2](https://github.com/SloppyBobbert/SudoFill/commit/1f953d299be547fc6fe3380b87106508246a9544))
* **docs:** add inbox search, unread filter, plain reader mode, and keyboard shortcuts ([b2533dc](https://github.com/SloppyBobbert/SudoFill/commit/b2533dc58f89ca37a2177024bc511850e07f4ebc))
* **docs:** add message deletion, unread tab title, link previews, and auto-copy on create ([bdb8c64](https://github.com/SloppyBobbert/SudoFill/commit/bdb8c64b42abd8894dd64ce31dbfff9e75f9a55b))
* **docs:** overhaul web mailbox demo UI and verification extraction ([cf9f057](https://github.com/SloppyBobbert/SudoFill/commit/cf9f057394dec78a0b61f6100e3be2298124e4ec))
* **email:** support deleting individual messages from active mailbox ([9273c70](https://github.com/SloppyBobbert/SudoFill/commit/9273c70080801166127059e83d01be3b4ccec35c))
* **ui:** add inbox search, keyboard nav, persona preview, and history search/export ([a55bc0c](https://github.com/SloppyBobbert/SudoFill/commit/a55bc0c23188056dcb9bcf8eb6c4c24a68ef08e0))
* **ui:** add session persona drawer, filled-field pills, reader mode toggle, and shortcuts to popup/sidepanel ([ceb97aa](https://github.com/SloppyBobbert/SudoFill/commit/ceb97aa20cd6e6c76cfab462ec13adc560415c10))
* **ui:** add undo autofill, message deletion, live persona sync, link previews, and unread tab title ([ad92bb6](https://github.com/SloppyBobbert/SudoFill/commit/ad92bb6f0903fbbd15151abd9db1f17d1ce16752))
* **ui:** introduce obsidian zinc design system and harden email html rendering ([1f7f262](https://github.com/SloppyBobbert/SudoFill/commit/1f7f2626361ca29fad2c2338169fca37a8ccef69))
* **ui:** redesign popup, sidepanel, full-page mailbox, and options page ([0dcae32](https://github.com/SloppyBobbert/SudoFill/commit/0dcae323ed82d18697e37701eccdc5b3a1d0b213))
* **verification:** extract next-line/spaced OTP codes and support shadow DOM and hyphenated segmented fills ([e699144](https://github.com/SloppyBobbert/SudoFill/commit/e6991443f54bb842785472a2978da4029600cb90))


### Bug Fixes

* bind receiver in webext api helper and ignore local .slim worktrees ([0c0ccf0](https://github.com/SloppyBobbert/SudoFill/commit/0c0ccf032517104eb3176a924a0bd0c6c5976987))
* **docs:** declare HTMLElement global for eslint ([a43c201](https://github.com/SloppyBobbert/SudoFill/commit/a43c20117f66c93ac7d1c4421a21690b481a13c9))
* harden autofill DOM helpers and redesign in-page verification toast ([f017007](https://github.com/SloppyBobbert/SudoFill/commit/f0170071ed0d56e42c8a811340fb72588b218c24))
* harden background lifecycle, polling cadence, read state, and token refresh ([2f439dc](https://github.com/SloppyBobbert/SudoFill/commit/2f439dcb2e48112c031774ed27d780d1314de6a0))


### Performance Improvements

* **email:** use Web Crypto in Mail.tm client, trim faker locale, and add message delete API ([595f833](https://github.com/SloppyBobbert/SudoFill/commit/595f8336bf6122a6925b6b0ee308205ae57f35a1))

## [0.4.0](https://github.com/bdtran2002/SudoFill/compare/sudofill-v0.3.1...sudofill-v0.4.0) (2026-04-24)


### Features

* add active polling status to the mailbox UI ([ed6cca9](https://github.com/bdtran2002/SudoFill/commit/ed6cca9b491109e79a0a8485577f6313e897f9a8))


### Bug Fixes

* address polling review feedback ([ceb2294](https://github.com/bdtran2002/SudoFill/commit/ceb2294789a37189ae886e2cd6152aba7921f821))
* harden settings and mailbox status updates ([406a255](https://github.com/bdtran2002/SudoFill/commit/406a25597f51187b190788eb976208226e3773c1))
* keep mailbox polling alive in the background ([bb6cc50](https://github.com/bdtran2002/SudoFill/commit/bb6cc508330c62abed38702270c3def483579264))
* let the sidebar panel use the full width ([daee9e9](https://github.com/bdtran2002/SudoFill/commit/daee9e9b365e8f2db64efd47a7d76ec0fb833641))
* show actual mailbox polling status ([fed33e1](https://github.com/bdtran2002/SudoFill/commit/fed33e10c84b6d1296d57c40b244b174218fff85))
* tighten mailbox visibility tracking ([2059657](https://github.com/bdtran2002/SudoFill/commit/20596578600025a199a12414cb9444bc1de2e0fe))

## [0.3.1](https://github.com/bdtran2002/SudoFill/compare/sudofill-v0.3.0...sudofill-v0.3.1) (2026-04-21)


### Bug Fixes

* restore Firefox toolbar popup sizing ([d0be9f6](https://github.com/bdtran2002/SudoFill/commit/d0be9f60900f912bd59246288dd285b230f97d5a))

## [0.3.0](https://github.com/bdtran2002/SudoFill/compare/sudofill-v0.2.0...sudofill-v0.3.0) (2026-04-21)


### Features

* let Firefox popup open the sidebar ([5348418](https://github.com/bdtran2002/SudoFill/commit/5348418f6de792f23dac16116282ef6e1fa99b04))
* let Firefox popup open the sidebar ([c5159f5](https://github.com/bdtran2002/SudoFill/commit/c5159f5762abde8fd4887db5cf6dc1b313f92da9))


### Bug Fixes

* accept tab id zero in popup autofill ([6b9632e](https://github.com/bdtran2002/SudoFill/commit/6b9632ee9c940bb7b57b0adc12fa39406bee2aa9))
* harden Firefox sidebar action errors ([20f3821](https://github.com/bdtran2002/SudoFill/commit/20f38211f74bab6b3c2202638340f35542feba02))
* keep Firefox on the popup UI ([918163a](https://github.com/bdtran2002/SudoFill/commit/918163a6b865a65edea542f996b56e27a47b8a05))
* preserve autofill helper edge cases ([be0df38](https://github.com/bdtran2002/SudoFill/commit/be0df38a85b9c5f2caca5b8b892c831ff4b043d4))
* restore fuzzy autofill fallback matching ([113de85](https://github.com/bdtran2002/SudoFill/commit/113de85a7c53f26a419c71f4e1de650079d14009))
* surface Firefox sidebar action failures ([108c091](https://github.com/bdtran2002/SudoFill/commit/108c091b44ddfca9f0b41bf89fba2c7e575db87a))

## [0.2.0](https://github.com/bdtran2002/SudoFill/compare/sudofill-v0.1.0...sudofill-v0.2.0) (2026-04-20)


### Features

* add autofill profile generation and page filling ([6b9e00b](https://github.com/bdtran2002/SudoFill/commit/6b9e00b066c93afbf1b168b34c3162e4fa226c3e))
* add autofill skeleton ([ff939f0](https://github.com/bdtran2002/SudoFill/commit/ff939f05111322d0b1190ebac1c0a13b60a4c7c7))
* add Mail.tm temp mailbox flow ([6e8f271](https://github.com/bdtran2002/SudoFill/commit/6e8f271e45920edac794ccfffde603f49b56d7e1))
* add Mail.tm temp mailbox support ([3f5efba](https://github.com/bdtran2002/SudoFill/commit/3f5efba7cb861b55e72efc4cb2c44596f44b1daa))
* preview forwarding settings UI ([3ee092e](https://github.com/bdtran2002/SudoFill/commit/3ee092e823543fcbade17433cf914617e3c7ac77))
* refresh popup and options UI ([7a603cb](https://github.com/bdtran2002/SudoFill/commit/7a603cb01e9570bf3cdea003ee5aeafccc419ad7))
* refresh popup and options visuals ([5f4497c](https://github.com/bdtran2002/SudoFill/commit/5f4497c5a766edb49cfaed93253b790dc6f448cd))


### Bug Fixes

* avoid lead-gen autofill targets ([a8fb83e](https://github.com/bdtran2002/SudoFill/commit/a8fb83e6771958fb60d471b852d733bd8108b4de))
* broaden signup autofill matching ([3625857](https://github.com/bdtran2002/SudoFill/commit/3625857b03f2a2ccba199ec9e82001ab657dd096))
* capture wrapper text for signup fields ([c68a9b1](https://github.com/bdtran2002/SudoFill/commit/c68a9b14612df17e080d5e8494bc89120b9cdec3))
* clarify autofill delivery failures ([0433e02](https://github.com/bdtran2002/SudoFill/commit/0433e02cafc0e9f601060e174d305817ed9db4e5))
* guard missing popup tab id ([13a32ea](https://github.com/bdtran2002/SudoFill/commit/13a32ea7fe3c96a17770ad21748c28408ff44a91))
* handle email-first auth autofill flows ([98d007b](https://github.com/bdtran2002/SudoFill/commit/98d007b85c0d473b284a97f932337417cd149f97))
* handle short signup name fields ([44c537f](https://github.com/bdtran2002/SudoFill/commit/44c537fb201cb8bed839f02cc7bf394a1bb04c35))
* harden autofill field targeting ([516f7e9](https://github.com/bdtran2002/SudoFill/commit/516f7e9e34d189cd3c4c722cd1d476ff6dde271a))
* harden autofill form targeting ([3fe69b9](https://github.com/bdtran2002/SudoFill/commit/3fe69b9f11a6d14c65f82992500a725ef9c13865))
* harden autofill matching and profile defaults ([bede2b6](https://github.com/bdtran2002/SudoFill/commit/bede2b6dd1d37e4da3b03aa77bd1b479211c7546))
* harden autofill settings and loading ([3015280](https://github.com/bdtran2002/SudoFill/commit/3015280915c6f2f197aca7a5b956ab8af5d6c639))
* harden mailbox commands and popup UX ([58e0c84](https://github.com/bdtran2002/SudoFill/commit/58e0c84f03e3c5592da3f653fc27f1eca23f337d))
* harden mailbox commands and popup UX ([af52241](https://github.com/bdtran2002/SudoFill/commit/af522415efac7727252494518db70218ffefa9fe))
* hide the sidepanel scrollbar ([e69ed67](https://github.com/bdtran2002/SudoFill/commit/e69ed671b41ed369dd7641e11ef09c048568920e))
* improve autofill edge-case handling ([027bc98](https://github.com/bdtran2002/SudoFill/commit/027bc9800be5baf303422bdd9e3d9dbc8098f633))
* improve autofill matching and popup errors ([05dc688](https://github.com/bdtran2002/SudoFill/commit/05dc688fe524036063e53a664de14785703fa1ab))
* improve autofill matching and popup errors ([9875ef4](https://github.com/bdtran2002/SudoFill/commit/9875ef4478ce458c6a78bb5467a9df7da2f1160a))
* make Firefox review config reproducible ([904cee8](https://github.com/bdtran2002/SudoFill/commit/904cee851f737ac7bbbc5c91437b31b672398a3b))
* move SudoFill into a side panel ([f9d358f](https://github.com/bdtran2002/SudoFill/commit/f9d358ff4633ee2ca2143d57f3890f165613da53))
* polish extension popup layout ([c4b7228](https://github.com/bdtran2002/SudoFill/commit/c4b7228f291095be7f940fde49fdc2f1a9a7d038))
* polish popup sizing and signup autofill ([ffe0d76](https://github.com/bdtran2002/SudoFill/commit/ffe0d7600fb4e08741a05b75ec5ae7c25166bb02))
* polish sidepanel layout and bundle Firefox addon ([c1d9039](https://github.com/bdtran2002/SudoFill/commit/c1d9039c03ac143c00b864d6a41403fedf028a33))
* resolve autofill lint failure ([f5b4cf9](https://github.com/bdtran2002/SudoFill/commit/f5b4cf968cc9c7425e385d8ce17f93de96885757))
* restore Chrome sidepanel action behavior ([27ee202](https://github.com/bdtran2002/SudoFill/commit/27ee2025297f602c138cc2880672749a516b8390))
* restore committed icon asset path ([f2d21e3](https://github.com/bdtran2002/SudoFill/commit/f2d21e358f90531d9c93432da4cb75b196e00c55))
* restore supported WXT icon config ([a41d82d](https://github.com/bdtran2002/SudoFill/commit/a41d82d020b16d7fc33b634dc0d7ad335b54a26d))
* stabilize Firefox flow and improve signup autofill ([6a5e692](https://github.com/bdtran2002/SudoFill/commit/6a5e692f89310a95bf0d8ed133b41e97ebdc03c4))
* support business signup name autofill ([8944713](https://github.com/bdtran2002/SudoFill/commit/894471382cfff7cc191a5f3cd1818d8ed764a617))
* tighten autofill targeting and matching ([b5774ed](https://github.com/bdtran2002/SudoFill/commit/b5774ed96e18569eb11ceff9bd46a1d7a0364114))
* widen popup layout and tighten Firefox review notes ([e90cd08](https://github.com/bdtran2002/SudoFill/commit/e90cd081f52a9a800439ca6ecc19b1743cfd9a4e))

## 0.1.0

- Initial public release.
