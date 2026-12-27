'use strict';

/* ============================================================================
   ذكرياتنا / Zekrayat — strings
   One table per language. No user-facing text lives anywhere else.
   ========================================================================== */

const I18N = {
  ar: {
    'app.name': 'ذكرياتنا',
    'app.tagline': 'ألبومات صور مشتركة بين الأصحاب والزمايل: كل واحد بحسابه، وكل الصور والذكريات في مكان واحد.',

    'time.now': 'دلوقتي',

    /* welcome */
    'welcome.hi': 'أهلاً يا {name}',
    'welcome.sub': 'دي أول مرة ليك هنا. خلينا نبدأ بحاجة تفضل معاك.',
    'welcome.album': 'اعمل أول ألبوم',
    'welcome.invite': 'اعزم زميل',
    'welcome.skip': 'تخطي',
    'welcome.needAlbum': 'اعمل ألبوم الأول، وبعدها اعزم اللي تحبهم.',

    /* invitations */
    'invites.title': 'العزومات',
    'invites.sub': 'حد عزمك على ألبوم. اقبل أو اعتذر، وانت اللي تقرر.',
    'invites.empty': 'مفيش عزومات جديدة دلوقتي.',
    'invites.from': 'من {name}',
    'invites.accept': 'اقبل',
    'invites.decline': 'اعتذر',
    'invites.accepted': 'بقيت عضو في الألبوم',
    'invites.declined': 'اعتذرت عن العزومة',
    'ios.title': 'ثبّت ذكرياتنا على الآيفون',
    'ios.sub': 'خطوتين في سفاري، وبعدها يفتح زي أي تطبيق من غير شريط المتصفح.',
    'ios.step1': 'اضغط زر المشاركة في شريط سفاري تحت.',
    'ios.step2': 'اختار «إضافة إلى الشاشة الرئيسية» من القائمة.',
    'ios.done': 'تمام',
    'account.changePhoto': 'غيّر صورة حسابك',
    'crop.title': 'ظبّط صورتك',
    'crop.hint': 'اسحب الصورة وقرّبها بالصوابع لحد ما تطلع زي ما تحب.',
    'crop.zoom': 'التقريب',
    'crop.use': 'استخدم الصورة',
    'crop.cancel': 'سيبها زي ما هي',
    'crop.saved': 'صورة حسابك اتغيّرت.',
    'account.photoSaved': 'صورة الحساب اتغيرت',

    /* auth */
    'auth.signupTitle': 'اعمل حسابك',
    'auth.loginTitle': 'أهلاً بيك تاني',
    'auth.signupSub': 'حسابك لوحدك، والألبومات بتشاركها مع اللي تحبهم.',
    'auth.loginSub': 'سجّل دخول تكمل صورك وذكرياتك.',
    'auth.login': 'دخول',
    'auth.eyebrowLogin': 'دخول الحساب',
    'auth.eyebrowSignup': 'حساب جديد',
    'auth.heroCap': 'صيف ٢٠٢٥ · البحر',
    'auth.footSignup': 'لسه معندكش حساب؟',
    'auth.footSignupCta': 'اعمل واحد',
    'auth.footLogin': 'عندك حساب بالفعل؟',
    'auth.signup': 'حساب جديد',
    'auth.name': 'الاسم',
    'auth.email': 'الإيميل',
    'auth.password': 'الباسورد',
    'auth.namePlaceholder': 'الاسم اللي تحب يظهر',
    'auth.passwordHint': '١٢ حرف على الأقل',
    'auth.passwordPh': 'اكتب باسوردك',
    'auth.submitSignup': 'اعمل الحساب',
    'auth.submitLogin': 'دخول',

    /* albums list */
    'albums.title': 'ألبوماتك',
    'albums.empty': 'لسه مفيش ألبومات',
    'albums.summary': '{albums} ألبوم · {photos} صورة',
    'albums.emptyTitle': 'ابدأ أول ألبوم',
    'albums.emptyBody': 'اجمع صوركم وذكرياتكم في مكان واحد، وابعت العزومة لزمايلك.',
    'albums.new': 'ألبوم جديد',
    'drawer.albums': 'ألبوم',
    'drawer.photos': 'صورة',

    /* counts */
    'count.albumOne': 'ألبوم واحد',
    'count.album': '{n} ألبوم',
    'count.photoOne': 'صورة واحدة',
    'count.photo': '{n} صورة',
    'count.memberOne': 'عضو واحد',
    'count.member': '{n} أعضاء',

    /* album */
    'album.created': 'اتعمل {when}',
    'album.upload': 'ارفع صور',
    'album.members': 'الأعضاء',
    'album.invite': 'اعزم زميل',
    'album.delete': 'امسح الألبوم',
    'cover.change': 'غيّر الغلاف',
    'cover.reset': 'رجّع الغلاف التلقائي',
    'cover.saved': 'الغلاف اتغير',
    'cover.resetDone': 'رجعنا الغلاف التلقائي',
    'cover.blur': 'تمويه الغلاف',
    'cover.blurOnCover': 'الغلاف مموّه',
    'cover.blurOn': 'الغلاف بقى مموّه',
    'cover.blurOff': 'الغلاف رجع واضح',
    'sheet.menu.title': 'خيارات الألبوم',
    'album.emptyTitle': 'الألبوم فاضي',
    'album.emptyBody': 'ارفع أول صورة، وابعت العزومة لزمايلك يشاركوا معاك.',

    /* new album sheet */
    'sheet.newAlbum.title': 'ألبوم جديد',
    'sheet.newAlbum.sub': 'اسم بسيط يفتكركم بالذكريات اللي جواه.',
    'field.albumName': 'اسم الألبوم',
    'ph.albumName': 'دفعة ٢٠٢٦',
    'field.albumDesc': 'وصف — اختياري',
    'ph.albumDesc': 'صور الترم والطلعات كلها في مكان واحد',
    'action.createAlbum': 'اعمل الألبوم',

    /* invite sheet */
    'sheet.members.title': 'الأعضاء',
    'sheet.invite.title': 'اعزم زميل',
    'sheet.invite.sub': 'اعمل لينك وابعته لأي حد تحبه على واتساب. اللي يفتحه بيدخل الألبوم على طول.',
    'field.inviteEmail': 'إيميله',
    'action.sendInvite': 'ابعت العزومة',

    /* invite links */
    'invite.new': 'اعمل لينك جديد',
    'invite.copy': 'انسخ',
    'invite.copied': 'اللينك اتنسخ، ابعته لأي حد تحبه.',
    'invite.revoke': 'الغي',
    'invite.revoked': 'اللينك اتلغى ومالوش لازمة خلاص.',
    'invite.left': 'فاضل {n} من {total}',
    'invite.leftOne': 'فاضل لينك واحد من {total}',
    'invite.unlimited': 'لينكات الدعوة مش محدودة عندك.',
    'invite.none': 'مفيش لينكات شغالة دلوقتي',
    'invite.singleUse': 'كل لينك بيستخدم مرة واحدة بس',
    'invite.expires': 'صالح {days} أيام',
    'invite.links': 'لينكاتك الشغالة',
    'invite.quotaFull': 'معاك {total} لينكات شغالة. الغي واحد عشان تعمل جديد.',

    /* joining through a link */
    'join.title': 'عزومة على ألبوم',
    'join.by': 'من {name}',
    'join.cta': 'انضم للألبوم',
    'join.needAccount': 'سجّل دخولك الأول وانضم',
    'join.dead.title': 'اللينك ده مش شغال',
    'join.dead.used': 'اللينك ده اتستخدم خلاص. كل لينك بيشتغل مرة واحدة.',
    'join.dead.revoked': 'اللينك ده اتلغى.',
    'join.dead.expired': 'اللينك ده انتهت صلاحيته.',
    'join.dead.missing': 'اللينك مش موجود. اتأكد إنك واخده كامل.',
    'join.open': 'افتح الألبوم',
    'join.verify.title': 'اللينك سليم، بس محتاج تأكد إيميلك الأول',
    'join.verify.body': 'بعتنالك تأكيد على {email}. افتح اللينك اللي في الإيميل، وبعد كده ارجع هنا واضغط جرب تاني.',
    'join.verify.send': 'ابعت التأكيد تاني',
    'join.verify.retry': 'أكدت إيميلي، جرب تاني',
    'join.working': 'بندخلك الألبوم…',
    'sheet.invite.inAlbum': 'في الألبوم',
    'tag.owner': 'صاحب الألبوم',
    'member.member': 'عضو',
    'member.gold': 'عضو جولد',
    'member.diamond': 'عضو بريميوم',
    'member.giveGold': 'اده جولد',
    'member.takeGold': 'شيل الجولد',
    'member.goldNote': 'ده من حقك انت بس.',
    'member.goldGiven': 'بقى عضو جولد.',
    'member.goldTaken': 'شيلت منه الجولد.',
    'member.close': 'تمام',
    'tag.pending': 'معزوم',
    'member.waiting': 'مستني يقبل العزومة',

    /* upload sheet */
    'sheet.upload.title': 'ارفع صور',
    'sheet.upload.sub': 'تقدر تختار كذا صورة مرة واحدة — JPG أو PNG أو WebP، لحد {mb} ميجا للصورة.',
    'upload.pick': 'اختار صور من جهازك',
    'field.caption': 'تعليق — اختياري',
    'ph.caption': 'أول يوم ترم',
    'upload.preparing': 'بنجهّز الصور…',
    'upload.uploading': 'بيرفع…',
    'upload.saving': 'بنحفظ…',
    'action.upload': 'ارفع',
    'picker.remove': 'شيل الصورة',

    /* account sheet */
    'sheet.account.title': 'حسابي',
    /* email confirmation, password, open sessions */
    'verify.confirmed': 'الإيميل متأكد',
    'verify.confirmedSub': 'تقدر تقبل عزومات أصحابك.',
    'verify.pending': 'الإيميل لسه مش متأكد',
    'verify.pendingSub': 'لحد ما تأكده مش هتقدر تقبل عزومة حد. باقي التطبيق شغال زي ما هو.',
    'verify.send': 'ابعتلي لينك التأكيد',
    'verify.sent': 'بعتنا اللينك على إيميلك، بص عليه.',
    'verify.done': 'إيميلك اتأكد، أهلاً بيك.',
    'verify.expired': 'اللينك ده انتهى أو اتستخدم قبل كده. اطلب واحد جديد من حسابي.',
    'verify.needFirst': 'أكد إيميلك الأول، وبعدها اقبل العزومة.',
    'pw.title': 'تغيير الباسورد',
    'pw.current': 'الباسورد الحالي',
    'pw.next': 'الباسورد الجديد',
    'pw.confirm': 'اكتبه تاني',
    'pw.hint': '١٢ حرف على الأقل',
    'pw.currentHint': 'الباسورد اللي بتدخل بيه',
    'pw.confirmHint': 'نفس الباسورد الجديد',
    'pw.save': 'حفظ الباسورد',
    'pw.saved': 'الباسورد اتغير، والأجهزة التانية اتقفلت.',
    'pw.mismatch': 'الباسوردين مش زي بعض.',
    'sessions.empty': 'مفيش جلسات مسجلة.',
    'sessions.error': 'مش قادر أجيب الأجهزة دلوقتي.',
    'sessions.retry': 'جرّب تاني',
    'sessions.title': 'الأجهزة المفتوحة',
    'sessions.loading': 'بجيب الأجهزة…',
    'sessions.this': 'الجهاز ده دلوقتي',
    'sessions.browser': 'متصفح',
    'sessions.lastSeen': 'آخر استخدام {when}',
    'sessions.revoke': 'اقفل الجهاز ده',
    'sessions.signOutOthers': 'اقفل كل الأجهزة التانية',
    'sessions.revoked': 'اتقفل.',
    'server.EMAIL_UNVERIFIED': 'أكد إيميلك الأول، وبعدها اقبل العزومة.',
    'server.TIER_NOT_GRANTABLE': 'الرتبة دي مش بتتوزع.',
    'server.NOT_YOURS_TO_GIVE': 'الحاجة دي مش من حقك.',
    'server.CANNOT_CHANGE_SELF': 'رتبتك مش بتتغير من هنا.',
    'server.TIER_LOCKED': 'الرتبة دي مش بتتغير.',
    'server.NOT_A_MEMBER': 'الحساب ده مش معاك في ألبوم.',
    'server.USER_NOT_FOUND': 'مفيش حساب بالرقم ده.',
    'server.BAD_USER': 'حساب مش معروف.',
    'server.MAIL_FAILED': 'مش قادر أبعت الإيميل دلوقتي، جرب بعد شوية.',
    'server.VERIFY_OFF': 'تأكيد الإيميل مش مفعّل.',
    'server.BAD_PASSWORD': 'الباسورد الحالي مش صح.',
    'server.PASSWORD_WEAK': 'الباسورد لازم ١٢ حرف أو أكتر وميكونش سهل.',

    'action.logout': 'خروج',
    'inviteApp.title': 'ادعي أصحابك على ذكرياتنا',
    'inviteApp.sub': 'ابعتلهم لينك التطبيق، ويعملوا حساب في ثانية.',
    'inviteApp.cta': 'ابعت اللينك',
    'inviteApp.copied': 'اتنسخ اللينك',
    'inviteApp.shareText': 'تعالى نشارك صورنا على ذكرياتنا',
    'install.title': 'ثبّت التطبيق',
    'install.body': 'أيقونة على الشاشة الرئيسية، ويفتح لوحده من غير المتصفح.',
    'settings.title': 'المظهر واللغة',
    'settings.theme': 'المظهر',
    'settings.lang': 'اللغة',
    'theme.system': 'النظام',
    'theme.light': 'فاتح',
    'theme.dark': 'غامق',

    /* confirms */
    'confirm.album.title': 'تمسح الألبوم؟',
    'confirm.album.body': 'كل الصور اللي جواه هتتمسح معاه، ومش هينفع نرجّعها.',
    'confirm.album.ok': 'امسح الألبوم',
    'confirm.photo.title': 'تمسح الصورة؟',
    'confirm.photo.body': 'الصورة هتتشال من الألبوم نهائي.',
    'confirm.photo.ok': 'امسح',
    'action.cancel': 'إلغاء',
    'action.close': 'قفل',

    /* lightbox */
    'lightbox.open': 'افتح الصورة',
    'lightbox.prev': 'السابق',
    'lightbox.next': 'التالي',
    'lightbox.delete': 'حذف',

    /* toasts */
    'toast.uploaded': 'الصور اترفعت',
    'toast.photoDeleted': 'الصورة اتمسحت',
    'toast.albumDeleted': 'الألبوم اتمسح',
    'toast.albumReady': 'الألبوم جاهز',
    'toast.installed': 'التطبيق اتثبت على جهازك',
    'toast.installing': 'تمام، بنثبّت التطبيق…',
    'invite.already': '{name} عضو أصلاً',
    'invite.pending': 'العزومة اتبعتت، ومستنية موافقته.',

    /* errors */
    'err.generic': 'حصل خطأ، جرب تاني.',
    'err.offline': 'مفيش نت دلوقتي. جرّب تاني أول ما الاتصال يرجع.',
    'err.upload': 'مقدرناش نرفع الصور، جرب تاني.',
    'err.network': 'الشبكة قطعت، جرب تاني.',
    'err.pickOne': 'اختار صورة واحدة على الأقل.',
    'err.tooBig': 'الصورة "{name}" أكبر من {mb} ميجا.',
    'offline.bar': 'مفيش نت دلوقتي — بتشوف اللي محفوظ على جهازك.',

    /* server error codes */
    'server.AUTH_REQUIRED': 'لازم تسجل دخول الأول.',
    'server.NAME_SHORT': 'اكتب اسمك (حرفين على الأقل).',
    'server.EMAIL_INVALID': 'الإيميل مش مكتوب صح.',
    'server.PASSWORD_SHORT': 'الباسورد لازم ٨ حروف أو أكتر.',
    'server.EMAIL_TAKEN': 'الإيميل ده متسجل قبل كده، جرب تسجل دخول.',
    'server.RATE_LIMIT': 'محاولات كتير غلط. استنى ١٠ دقايق وجرب تاني.',
    'server.BAD_CREDENTIALS': 'الإيميل أو الباسورد غلط.',
    'server.ALBUM_NOT_FOUND': 'الألبوم مش موجود.',
    'server.NOT_MEMBER': 'مش عضو في الألبوم ده.',
    'server.ALBUM_NAME_SHORT': 'اكتب اسم للألبوم.',
    'server.NO_PHOTOS': 'مفيش صور مرفوعة (JPG أو PNG أو WebP أو GIF).',
    'server.PHOTO_NOT_FOUND': 'الصورة مش موجودة.',
    'server.PHOTO_DELETE_FORBIDDEN': 'مش مسموح تمسح الصورة دي.',
    'server.ALBUM_DELETE_FORBIDDEN': 'صاحب الألبوم بس اللي يقدر يمسحه.',
    'server.TOO_LARGE': 'الصورة أكبر من الحد المسموح.',
    'server.INVITE_NOT_FOUND': 'العزومة مش موجودة.',
    'server.SERVER_ERROR': 'حصل خطأ عندنا، جرب تاني.',
  },

  en: {
    'app.name': 'Zekrayat',
    'app.tagline': 'Shared photo albums for friends and classmates: everyone on their own account, every photo in one place.',

    'time.now': 'just now',

    /* welcome */
    'welcome.hi': 'Hey {name}',
    'welcome.sub': 'First time here. Start with something worth keeping.',
    'welcome.album': 'Create your first album',
    'welcome.invite': 'Invite a classmate',
    'welcome.skip': 'Skip',
    'welcome.needAlbum': 'Create an album first, then invite whoever you like.',

    /* invitations */
    'invites.title': 'Invitations',
    'invites.sub': 'Someone invited you to an album. Accept or decline, it is your call.',
    'invites.empty': 'No new invitations right now.',
    'invites.from': 'From {name}',
    'invites.accept': 'Accept',
    'invites.decline': 'Decline',
    'invites.accepted': 'You joined the album',
    'invites.declined': 'Invitation declined',
    'ios.title': 'Add Zekrayat to your iPhone',
    'ios.sub': 'Two steps in Safari, then it opens like an app, without the browser bar.',
    'ios.step1': 'Tap the Share button in Safari at the bottom.',
    'ios.step2': 'Choose "Add to Home Screen" from the list.',
    'ios.done': 'Got it',
    'account.changePhoto': 'Change your photo',
    'crop.title': 'Frame your photo',
    'crop.hint': 'Drag the photo and pinch to zoom until the circle holds the part you want.',
    'crop.zoom': 'Zoom',
    'crop.use': 'Use this photo',
    'crop.cancel': 'Keep the old one',
    'crop.saved': 'Your photo changed.',
    'account.photoSaved': 'Profile photo updated',

    /* auth */
    'auth.signupTitle': 'Create your account',
    'auth.loginTitle': 'Welcome back',
    'auth.signupSub': 'An account of your own, and albums you share with whoever you like.',
    'auth.loginSub': 'Sign in to get back to your photos and memories.',
    'auth.login': 'Sign in',
    'auth.eyebrowLogin': 'Sign in',
    'auth.eyebrowSignup': 'Sign up',
    'auth.heroCap': 'SUMMER 2025 · THE SEA',
    'auth.footSignup': "Don't have an account?",
    'auth.footSignupCta': 'Create one',
    'auth.footLogin': 'Already have an account?',
    'auth.signup': 'Sign up',
    'auth.name': 'Name',
    'auth.email': 'Email',
    'auth.password': 'Password',
    'auth.namePlaceholder': 'The name you want to show',
    'auth.passwordHint': 'At least 12 characters',
    'auth.passwordPh': 'Enter your password',
    'auth.submitSignup': 'Create account',
    'auth.submitLogin': 'Sign in',

    /* albums list */
    'albums.title': 'Your albums',
    'albums.empty': 'No albums yet',
    'albums.summary': '{albums} albums · {photos} photos',
    'albums.emptyTitle': 'Start your first album',
    'albums.emptyBody': 'Put your photos in one place, then invite your friends in.',
    'albums.new': 'New album',
    'drawer.albums': 'albums',
    'drawer.photos': 'photos',

    /* counts */
    'count.albumOne': '1 album',
    'count.album': '{n} albums',
    'count.photoOne': '1 photo',
    'count.photo': '{n} photos',
    'count.memberOne': '1 member',
    'count.member': '{n} members',

    /* album */
    'album.created': 'Created {when}',
    'album.upload': 'Upload photos',
    'album.members': 'Members',
    'album.invite': 'Invite a friend',
    'album.delete': 'Delete album',
    'cover.change': 'Change cover',
    'cover.reset': 'Use the automatic cover',
    'cover.saved': 'Cover updated',
    'cover.resetDone': 'Back to the automatic cover',
    'cover.blur': 'Blur the cover',
    'cover.blurOnCover': 'Cover hidden',
    'cover.blurOn': 'Cover is hidden now',
    'cover.blurOff': 'Cover is visible again',
    'sheet.menu.title': 'Album options',
    'album.emptyTitle': 'This album is empty',
    'album.emptyBody': 'Upload the first photo, then invite your friends to add theirs.',

    /* new album sheet */
    'sheet.newAlbum.title': 'New album',
    'sheet.newAlbum.sub': 'A simple name that brings the memories back.',
    'field.albumName': 'Album name',
    'ph.albumName': 'Class of 2026',
    'field.albumDesc': 'Description — optional',
    'ph.albumDesc': 'Term photos and trips, all in one place',
    'action.createAlbum': 'Create album',

    /* invite sheet */
    'sheet.members.title': 'Members',
    'sheet.invite.title': 'Invite a friend',
    'sheet.invite.sub': 'Make a link and send it to whoever you like on WhatsApp. Whoever opens it joins the album.',
    'field.inviteEmail': 'Their email',
    'action.sendInvite': 'Send invite',

    /* invite links */
    'invite.new': 'Make a new link',
    'invite.copy': 'Copy',
    'invite.copied': 'Link copied. Send it to whoever you like.',
    'invite.revoke': 'Revoke',
    'invite.revoked': 'That link is dead now.',
    'invite.left': '{n} of {total} left',
    'invite.leftOne': '1 of {total} left',
    'invite.unlimited': 'You have unlimited invite links.',
    'invite.none': 'No live links right now',
    'invite.singleUse': 'Each link works once',
    'invite.expires': 'Good for {days} days',
    'invite.links': 'Your live links',
    'invite.quotaFull': 'You have {total} live links. Revoke one to make another.',

    /* joining through a link */
    'join.title': 'Album invitation',
    'join.by': 'From {name}',
    'join.cta': 'Join the album',
    'join.needAccount': 'Sign in first, then join',
    'join.dead.title': 'This link does not work',
    'join.dead.used': 'This link has been used already. Each link works once.',
    'join.dead.revoked': 'This link was revoked.',
    'join.dead.expired': 'This link has expired.',
    'join.dead.missing': 'No such link. Check you copied all of it.',
    'join.open': 'Open the album',
    'join.verify.title': 'The link is fine. Confirm your email first',
    'join.verify.body': 'We sent a confirmation to {email}. Open the link in that email, then come back and press try again.',
    'join.verify.send': 'Send the confirmation again',
    'join.verify.retry': 'I confirmed my email, try again',
    'join.working': 'Adding you to the album…',
    'sheet.invite.inAlbum': 'In this album',
    'tag.owner': 'Owner',
    'member.member': 'member',
    'member.gold': 'gold member',
    'member.diamond': 'premium member',
    'member.giveGold': 'Give gold',
    'member.takeGold': 'Remove gold',
    'member.goldNote': 'Yours to give.',
    'member.goldGiven': 'Gold given.',
    'member.goldTaken': 'Gold removed.',
    'member.close': 'Done',
    'tag.pending': 'Invited',
    'member.waiting': 'Waiting to accept',

    /* upload sheet */
    'sheet.upload.title': 'Upload photos',
    'sheet.upload.sub': 'Pick as many photos as you like — JPG, PNG or WebP, up to {mb} MB each.',
    'upload.pick': 'Choose photos from your device',
    'field.caption': 'Caption — optional',
    'ph.caption': 'First day of term',
    'upload.preparing': 'Preparing…',
    'upload.uploading': 'Uploading…',
    'upload.saving': 'Saving…',
    'action.upload': 'Upload',
    'picker.remove': 'Remove photo',

    /* account sheet */
    'sheet.account.title': 'My account',
    /* email confirmation, password, open sessions */
    'verify.confirmed': 'Email confirmed',
    'verify.confirmedSub': 'You can accept invitations from friends.',
    'verify.pending': 'Email not confirmed yet',
    'verify.pendingSub': 'Until you confirm it you cannot accept an invitation. Everything else works as usual.',
    'verify.send': 'Send me the link',
    'verify.sent': 'Sent. Check your inbox.',
    'verify.done': 'Email confirmed. Welcome.',
    'verify.expired': 'That link expired or was already used. Ask for a new one in My account.',
    'verify.needFirst': 'Confirm your email first, then accept the invitation.',
    'pw.title': 'Change password',
    'pw.current': 'Current password',
    'pw.next': 'New password',
    'pw.confirm': 'Type it again',
    'pw.hint': '12 characters or more',
    'pw.currentHint': 'The password you sign in with',
    'pw.confirmHint': 'The same new password',
    'pw.save': 'Save password',
    'pw.saved': 'Password changed. Other devices are signed out.',
    'pw.mismatch': 'The two passwords do not match.',
    'sessions.empty': 'No sessions recorded.',
    'sessions.error': 'Could not load your devices.',
    'sessions.retry': 'Try again',
    'drawer.albumOne': 'album',
    'drawer.photoOne': 'photo',
    'sessions.title': 'Signed-in devices',
    'sessions.loading': 'Loading devices…',
    'sessions.this': 'This device, now',
    'sessions.browser': 'Browser',
    'sessions.lastSeen': 'Last used {when}',
    'sessions.revoke': 'Sign out this device',
    'sessions.signOutOthers': 'Sign out every other device',
    'sessions.revoked': 'Signed out.',
    'server.EMAIL_UNVERIFIED': 'Confirm your email first, then accept the invitation.',
    'server.TIER_NOT_GRANTABLE': 'That tier is not yours to hand out.',
    'server.NOT_YOURS_TO_GIVE': 'That is not yours to give.',
    'server.CANNOT_CHANGE_SELF': 'Your own tier does not change here.',
    'server.TIER_LOCKED': 'That tier does not change.',
    'server.NOT_A_MEMBER': 'That account is not in an album with you.',
    'server.USER_NOT_FOUND': 'No account with that id.',
    'server.BAD_USER': 'Unknown account.',
    'server.MAIL_FAILED': 'Could not send the email just now. Try again shortly.',
    'server.VERIFY_OFF': 'Email confirmation is not switched on.',
    'server.BAD_PASSWORD': 'That password is not right.',
    'server.PASSWORD_WEAK': 'A password needs 12 characters or more and should not be an easy one.',

    'action.logout': 'Sign out',
    'inviteApp.title': 'Bring your friends to Zekrayat',
    'inviteApp.sub': 'Send them the app link, they can make an account in a second.',
    'inviteApp.cta': 'Send the link',
    'inviteApp.copied': 'Link copied',
    'inviteApp.shareText': 'Come share our photos on Zekrayat',
    'install.title': 'Install the app',
    'install.body': 'An icon on your home screen, opening on its own without the browser.',
    'settings.title': 'Look and language',
    'settings.theme': 'Theme',
    'settings.lang': 'Language',
    'theme.system': 'System',
    'theme.light': 'Light',
    'theme.dark': 'Dark',

    /* confirms */
    'confirm.album.title': 'Delete this album?',
    'confirm.album.body': 'Every photo inside goes with it, and there is no getting it back.',
    'confirm.album.ok': 'Delete album',
    'confirm.photo.title': 'Delete this photo?',
    'confirm.photo.body': 'The photo comes out of the album for good.',
    'confirm.photo.ok': 'Delete',
    'action.cancel': 'Cancel',
    'action.close': 'Close',

    /* lightbox */
    'lightbox.open': 'Open photo',
    'lightbox.prev': 'Previous',
    'lightbox.next': 'Next',
    'lightbox.delete': 'Delete',

    /* toasts */
    'toast.uploaded': 'Photos uploaded',
    'toast.photoDeleted': 'Photo deleted',
    'toast.albumDeleted': 'Album deleted',
    'toast.albumReady': 'Album created',
    'toast.installed': 'The app is on your device',
    'toast.installing': 'Installing the app…',
    'invite.already': '{name} is already a member',
    'invite.pending': 'Invite sent. They join once they accept.',

    /* errors */
    'err.generic': 'Something went wrong. Try again.',
    'err.offline': 'No connection right now. Try again once you are back online.',
    'err.upload': 'The upload did not go through. Try again.',
    'err.network': 'The connection dropped. Try again.',
    'err.pickOne': 'Pick at least one photo.',
    'err.tooBig': '"{name}" is bigger than {mb} MB.',
    'offline.bar': 'No connection — you are seeing what is saved on your device.',

    /* server error codes */
    'server.AUTH_REQUIRED': 'Sign in first.',
    'server.NAME_SHORT': 'Enter your name (2 characters or more).',
    'server.EMAIL_INVALID': 'That email does not look right.',
    'server.PASSWORD_SHORT': 'The password needs at least 8 characters.',
    'server.EMAIL_TAKEN': 'That email is already registered. Try signing in.',
    'server.RATE_LIMIT': 'Too many wrong tries. Wait 10 minutes and try again.',
    'server.BAD_CREDENTIALS': 'Wrong email or password.',
    'server.ALBUM_NOT_FOUND': 'That album does not exist.',
    'server.NOT_MEMBER': 'You are not a member of this album.',
    'server.ALBUM_NAME_SHORT': 'Give the album a name.',
    'server.NO_PHOTOS': 'No photos uploaded (JPG, PNG, WebP or GIF).',
    'server.PHOTO_NOT_FOUND': 'That photo does not exist.',
    'server.PHOTO_DELETE_FORBIDDEN': 'You cannot delete this photo.',
    'server.ALBUM_DELETE_FORBIDDEN': 'Only the album owner can delete it.',
    'server.TOO_LARGE': 'That photo is over the size limit.',
    'server.INVITE_NOT_FOUND': 'That invitation is not there any more.',
    'server.SERVER_ERROR': 'Something broke on our side. Try again.',
  },
};

const LANG_KEY = 'zk.lang';
const THEME_KEY = 'zk.theme';

function detectLang() {
  const saved = localStorage.getItem(LANG_KEY);
  if (saved === 'ar' || saved === 'en') return saved;
  const nav = (navigator.language || 'ar').toLowerCase();
  return nav.startsWith('ar') ? 'ar' : 'en';
}

let lang = detectLang();

/* A variable dropped into a string is text, never markup. Anything that goes
   through t() is escaped here, so a display name cannot become an element no
   matter which template it lands in. The rare caller that needs real markup
   passes raw(...) and owns the escaping inside it. */
const escapeVar = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));

function raw(value) {
  return { __html: String(value ?? '') };
}

const isRaw = (value) => Boolean(value) && typeof value === 'object' && typeof value.__html === 'string';

function t(key, vars) {
  const table = I18N[lang] || I18N.ar;
  let text = table[key];
  if (text === undefined) text = I18N.ar[key];
  if (text === undefined) return key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name) => {
    if (vars[name] === undefined) return match;
    return isRaw(vars[name]) ? vars[name].__html : escapeVar(vars[name]);
  });
}

const isRtl = () => lang === 'ar';

function applyLang() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = t('app.name');
  const desc = document.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute('content', t('app.tagline'));
  const appTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appTitle) appTitle.setAttribute('content', t('app.name'));
}

function setLang(next) {
  lang = next === 'en' ? 'en' : 'ar';
  localStorage.setItem(LANG_KEY, lang);
  applyLang();
}

/* theme: system | light | dark */

const systemPrefersDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

function storedTheme() {
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
}

function resolvedTheme(pref = storedTheme()) {
  if (pref === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return pref;
}

function applyTheme(pref = storedTheme()) {
  const resolved = resolvedTheme(pref);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themePref = pref;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#f7f4f1' : '#0a0818');
}

function setTheme(pref) {
  const next = pref === 'light' || pref === 'dark' ? pref : 'system';
  const before = document.documentElement.dataset.theme;
  localStorage.setItem(THEME_KEY, next);
  const after = resolvedTheme(next);
  // One switch changes hundreds of surfaces at once. For a third of a second
  // every element is allowed to transition its colours, so the whole screen
  // moves together instead of the page background fading while the rest snaps.
  const root = document.documentElement;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm && before !== after) {
    root.classList.add('theme-fading');
    clearTimeout(setTheme._t);
    setTheme._t = setTimeout(() => root.classList.remove('theme-fading'), 340);
  }
  applyTheme(next);
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (storedTheme() === 'system') applyTheme('system');
});

applyLang();
applyTheme();
