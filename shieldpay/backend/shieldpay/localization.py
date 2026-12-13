"""Localized API errors. English details remain the default for API clients."""

ERRORS = {
    "A receipt becomes available after settlement.": ("Квитанция доступна после оплаты.", "Түбіртек төлем расталған соң қолжетімді."),
    "An account already uses this email.": ("Эта почта уже используется.", "Бұл пошта тіркелген."),
    "Batch creation supports standalone Demo invoices.": ("Пакетное создание доступно для отдельных демо-счетов.", "Топтап жасау жеке демо шоттарға қолжетімді."),
    "Checkout streaming is busy. Retry shortly.": ("Канал обновления статуса перегружен. Повторите позже.", "Күйді жаңарту арнасы бос емес. Кейін қайталаңыз."),
    "External explanation is unavailable on this deployment.": ("Внешние пояснения не настроены.", "Сыртқы түсіндірмелер бапталмаған."),
    "External explanation is unavailable. Local analysis is still available.": ("Внешние пояснения недоступны. Локальный анализ работает.", "Сыртқы түсіндірме қолжетімсіз. Жергілікті талдау қолжетімді."),
    "External explanation limit reached. Retry in a minute.": ("Лимит внешних пояснений исчерпан. Повторите через минуту.", "Сыртқы түсіндірме шегіне жеттіңіз. Бір минуттан соң қайталаңыз."),
    "Insufficient Demo balance.": ("Недостаточно средств на демо-балансе.", "Демо теңгерімде қаражат жеткіліксіз."),
    "Invalid email or password.": ("Неверная почта или пароль.", "Пошта немесе құпиясөз қате."),
    "Record not found.": ("Запись не найдена.", "Жазба табылмады."),
    "Sandbox keys only create Demo invoices.": ("Ключи песочницы создают только демо-счета.", "Сынақ кілттері тек демо шоттарды жасайды."),
    "Select a date range of up to 366 days.": ("Выберите период до 366 дней.", "366 күнге дейінгі кезеңді таңдаңыз."),
    "The external provider did not return an explanation.": ("Внешний сервис не вернул пояснение.", "Сыртқы қызмет түсіндірме қайтармады."),
    "This idempotency key was used with a different Demo transfer.": ("Этот ключ запроса уже использовался для другого демо-перевода.", "Бұл қайталануды болдырмау кілті басқа демо аударым үшін қолданылған."),
    "This report link is unavailable.": ("Ссылка на отчёт недоступна.", "Есеп сілтемесі қолжетімсіз."),
    "Use a registered account for this action.": ("Для этого действия войдите в зарегистрированный аккаунт.", "Бұл әрекет үшін тіркелген аккаунтқа кіріңіз."),
    "Wallet refresh limit reached. Try again in a minute.": ("Лимит проверок кошелька исчерпан. Повторите через минуту.", "Әмиянды тексеру шегіне жеттіңіз. Бір минуттан соң қайталаңыз."),
    "A sandbox API key is required.": ("Требуется ключ API песочницы.", "Сынақ API кілті қажет."),
    "Invalid sandbox API key.": ("Неверный ключ API песочницы.", "Сынақ API кілті қате."),
    "Sign in to continue.": ("Войдите, чтобы продолжить.", "Жалғастыру үшін кіріңіз."),
    "Use a registered account for Testnet.": ("Для Testnet требуется зарегистрированный аккаунт.", "Сынақ желісі үшін тіркелген аккаунт қажет."),
    "Use the configured Testnet operator account.": ("Войдите в аккаунт настроенного оператора Testnet.", "Бапталған сынақ желісі операторының аккаунтына кіріңіз."),
    "Enter a valid WebP image.": ("Выберите корректное изображение WebP.", "Жарамды WebP суретін таңдаңыз."),
    "Enter a valid email address.": ("Введите корректный адрес электронной почты.", "Жарамды пошта мекенжайын енгізіңіз."),
    "A current market rate is required to issue a quote.": ("Для котировки нужен актуальный рыночный курс.", "Бағам ұсынысы үшін ағымдағы нарық бағамы қажет."),
    "Enter a positive fiat amount with up to two decimal places.": ("Введите положительную сумму с точностью до двух знаков после запятой.", "Үтірден кейін екі таңбаға дейінгі оң соманы енгізіңіз."),
    "Market rates are temporarily unavailable.": ("Рыночные курсы временно недоступны.", "Нарық бағамдары уақытша қолжетімсіз."),
    "The converted amount is outside the invoice limits.": ("Сумма после пересчёта выходит за допустимые пределы.", "Айырбасталған сома шот шегінен тыс."),
    "The quote is invalid or has expired. Request a new quote.": ("Котировка неверна или истекла. Запросите новую.", "Бағам ұсынысы жарамсыз немесе мерзімі өткен. Жаңасын сұраңыз."),
    "ZEC price history is temporarily unavailable.": ("История цены ZEC временно недоступна.", "ZEC бағасының тарихы уақытша қолжетімсіз."),
    "An invoice with observed payments cannot be cancelled.": ("Счёт с обнаруженным платежом нельзя отменить.", "Төлемі анықталған шоттан бас тарту мүмкін емес."),
    "Confirm the existing simulated payment first.": ("Сначала подтвердите текущий демо-платёж.", "Алдымен ағымдағы демо төлемді растаңыз."),
    "Demo invoices use a simulated checkout.": ("Демо-счета оплачиваются в режиме симуляции.", "Демо шоттардың төлемі модельденеді."),
    "Enter a fresh shielded receiving address tracked by the watch-only wallet.": ("Введите новый экранированный адрес, отслеживаемый кошельком для просмотра.", "Тек көруге арналған әмиян бақылайтын жаңа қорғалған мекенжай енгізіңіз."),
    "Item not found.": ("Элемент не найден.", "Элемент табылмады."),
    "Only Testnet invoices support wallet reconciliation.": ("Сверка с кошельком доступна для счетов Testnet.", "Әмиянмен салыстыру сынақ желісіндегі шоттарға қолжетімді."),
    "Payment link not found.": ("Ссылка на оплату не найдена.", "Төлем сілтемесі табылмады."),
    "Simulate a payment before confirming it.": ("Сначала симулируйте платёж.", "Алдымен төлемді модельдеңіз."),
    "Simulation is only available for Demo invoices.": ("Симуляция доступна для демо-счетов.", "Модельдеу демо шоттарға қолжетімді."),
    "The payment would exceed the Zcash supply.": ("Сумма платежа превышает объём эмиссии Zcash.", "Төлем сомасы Zcash эмиссиясынан асады."),
    "This address or idempotency key is already in use.": ("Этот адрес или ключ запроса уже используется.", "Бұл мекенжай немесе қайталануды болдырмау кілті қолданылып қойған."),
    "This idempotency key was already used with different invoice details.": ("Этот ключ запроса использован с другими реквизитами счёта.", "Бұл қайталануды болдырмау кілті басқа шот деректерімен қолданылған."),
    "This invoice is closed for new payments.": ("Приём новых платежей по этому счёту закрыт.", "Бұл шотқа жаңа төлем қабылдау жабық."),
    "Use a fresh address with no payment history.": ("Используйте новый адрес без истории платежей.", "Төлем тарихы жоқ жаңа мекенжайды пайдаланыңыз."),
    "Browser Push is not configured.": ("Уведомления браузера не настроены.", "Браузер хабарландырулары бапталмаған."),
    "Browser subscription not found.": ("Подписка браузера не найдена.", "Браузер жазылымы табылмады."),
    "Email delivery is not configured.": ("Отправка по почте не настроена.", "Пошта арқылы жіберу бапталмаған."),
    "Invalid push subscription key.": ("Неверный ключ подписки.", "Жазылым кілті жарамсыз."),
    "Remove an existing browser subscription first.": ("Сначала удалите одну из подписок браузера.", "Алдымен бұрынғы браузер жазылымдарының бірін жойыңыз."),
    "Telegram delivery is not configured for this account.": ("Telegram для этого аккаунта не настроен.", "Бұл аккаунт үшін Telegram бапталмаған."),
    "This browser subscription already exists.": ("Эта подписка браузера уже существует.", "Бұл браузер жазылымы бар."),
    "This browser subscription belongs to another account.": ("Подписка браузера принадлежит другому аккаунту.", "Браузер жазылымы басқа аккаунтқа тиесілі."),
    "Unsupported browser push service.": ("Сервис уведомлений этого браузера не поддерживается.", "Бұл браузердің хабарландыру қызметіне қолдау көрсетілмейді."),
    "Notification not found.": ("Уведомление не найдено.", "Хабарландыру табылмады."),
    "Password recovery is unavailable on this deployment.": ("Восстановление пароля не настроено.", "Құпиясөзді қалпына келтіру бапталмаған."),
    "The recovery link is invalid or has expired.": ("Ссылка восстановления неверна или истекла.", "Қалпына келтіру сілтемесі жарамсыз немесе мерзімі өткен."),
    "Authenticator setup has expired. Start again.": ("Время настройки аутентификатора истекло. Начните снова.", "Аутентификаторды баптау мерзімі аяқталды. Қайта бастаңыз."),
    "Enter a valid authenticator code.": ("Введите корректный код аутентификатора.", "Аутентификатордың жарамды кодын енгізіңіз."),
    "Enter your authenticator or recovery code.": ("Введите код аутентификатора или восстановления.", "Аутентификатор немесе қалпына келтіру кодын енгізіңіз."),
    "Invalid or already used verification code.": ("Код неверен или уже использован.", "Код жарамсыз немесе қолданылған."),
    "Invalid password.": ("Неверный пароль.", "Құпиясөз қате."),
    "Two-factor authentication is already disabled.": ("Двухфакторная аутентификация уже отключена.", "Екі факторлы аутентификация өшірулі."),
    "Two-factor authentication is already enabled.": ("Двухфакторная аутентификация уже включена.", "Екі факторлы аутентификация қосулы."),
    "Each cart item must appear once.": ("Каждый товар должен быть указан в корзине один раз.", "Әр тауар себетте бір рет көрсетілуі керек."),
    "One or more items are no longer available in this quantity.": ("Некоторых товаров больше нет в указанном количестве.", "Кейбір тауарлар көрсетілген мөлшерде жоқ."),
    "One or more products are unavailable in this storefront.": ("Некоторые товары недоступны в этом магазине.", "Кейбір тауарлар бұл дүкенде қолжетімсіз."),
    "Product not found.": ("Товар не найден.", "Тауар табылмады."),
    "Store logo unavailable.": ("Логотип магазина недоступен.", "Дүкен логотипі қолжетімсіз."),
    "Testnet store checkout requires an operator address pool.": ("Для оплаты в Testnet требуется пул адресов оператора.", "Сынақ желісінде төлеу үшін оператордың мекенжай қоры қажет."),
    "No unused Testnet store address is available.": ("Нет свободных Testnet-адресов для оплаты в магазине.", "Дүкенде төлеуге жарайтын бос сынақ мекенжайы жоқ."),
    "The store payment mode changed. Reload the store.": ("Режим оплаты изменился. Обновите страницу магазина.", "Төлем режимі өзгерді. Дүкен бетін жаңартыңыз."),
    "Testnet store verification timed out. Retry checkout.": ("Проверка Testnet заняла слишком много времени. Повторите попытку оплаты.", "Сынақ желісін тексеру уақыты аяқталды. Төлемді қайта көріңіз."),
    "Storefront unavailable.": ("Витрина недоступна.", "Дүкен беті қолжетімсіз."),
    "The cart total is outside the invoice limits.": ("Сумма корзины выходит за допустимые пределы.", "Себет сомасы шот шегінен тыс."),
    "This checkout request used different items.": ("В исходном запросе оформления были другие товары.", "Бастапқы тапсырыс сұрауында басқа тауарлар болған."),
    "This discount code is unavailable.": ("Этот код скидки недоступен.", "Бұл жеңілдік коды қолжетімсіз."),
    "Invitation is invalid or expired.": ("Приглашение неверно или истекло.", "Шақыру жарамсыз немесе мерзімі өткен."),
    "Only the owner can manage administrators.": ("Управлять администраторами может владелец.", "Әкімшілерді тек кеңістік иесі басқара алады."),
    "This account already belongs to the workspace.": ("Этот аккаунт уже состоит в команде.", "Бұл аккаунт командаға тіркелген."),
    "Workspace access was revoked. Reload to return to your workspace.": ("Доступ отозван. Обновите страницу для возврата в своё пространство.", "Қолжетімділік кері қайтарылды. Жеке кеңістікке оралу үшін бетті жаңартыңыз."),
    "Workspace changed. Reload before continuing.": ("Рабочее пространство изменилось. Обновите страницу.", "Жұмыс кеңістігі ауысты. Бетті жаңартыңыз."),
    "Workspace member not found.": ("Участник не найден.", "Қатысушы табылмады."),
    "Workspace not found.": ("Рабочее пространство не найдено.", "Жұмыс кеңістігі табылмады."),
    "Your workspace role does not allow this action.": ("Ваша роль не разрешает это действие.", "Рөліңіз бұл әрекетке рұқсат бермейді."),
    "A Zcash Testnet Zebra node is required.": ("Требуется узел Zebra сети Zcash Testnet.", "Zcash сынақ желісінің Zebra түйіні қажет."),
    "A Zcash shielded address cannot mix letter case.": ("Экранированный адрес Zcash не допускает смешения регистра.", "Қорғалған Zcash мекенжайында бас және кіші әріптер араласпауы керек."),
    "Configure a dedicated watch-only Zallet account.": ("Настройте отдельный аккаунт Zallet для просмотра.", "Тек көруге арналған бөлек Zallet аккаунтын баптаңыз."),
    "Enter a valid Zcash Testnet address.": ("Введите корректный адрес Zcash Testnet.", "Zcash сынақ желісінің жарамды мекенжайын енгізіңіз."),
    "Invoices require a shielded destination.": ("Для счёта требуется экранированный адрес.", "Шот үшін қорғалған мекенжай қажет."),
    "Invoices require shielded receivers only.": ("Для счёта нужны только экранированные получатели.", "Шот үшін тек қорғалған қабылдаушылар қажет."),
    "No supported receivers were found in this Unified Address.": ("Единый адрес не содержит поддерживаемых получателей.", "Біріктірілген мекенжайда қолдау көрсетілетін қабылдаушылар жоқ."),
    "Testnet advanced during the scan. Try again.": ("Во время проверки появились новые блоки. Повторите проверку.", "Тексеру кезінде жаңа блоктар пайда болды. Қайталаңыз."),
    "Testnet wallet RPC is not configured.": ("RPC кошелька Testnet не настроен.", "Сынақ әмиянының RPC интерфейсі бапталмаған."),
    "Testnet wallet could not verify this request.": ("Кошелёк Testnet не смог проверить запрос.", "Сынақ әмияны сұрауды тексере алмады."),
    "The Zallet watch-only wallet must be synced to the Testnet node.": ("Кошелёк Zallet для просмотра должен быть синхронизирован с узлом Testnet.", "Тек көруге арналған Zallet әмиянын сынақ түйінімен синхрондау қажет."),
    "The address is not tracked by the dedicated Zallet watch-only account.": ("Выделенный аккаунт Zallet для просмотра не отслеживает этот адрес.", "Тек көруге арналған Zallet аккаунты бұл мекенжайды бақыламайды."),
    "The dedicated Zallet account exceeds the supported scan window.": ("История аккаунта Zallet превышает поддерживаемый диапазон сканирования.", "Zallet аккаунтының тарихы қолдау көрсетілетін сканерлеу аралығынан асады."),
    "The wallet rejected the supplied address or parameters.": ("Кошелёк отклонил адрес или параметры.", "Әмиян мекенжайды немесе параметрлерді қабылдамады."),
    "The wallet rejected this Zcash Testnet address.": ("Кошелёк отклонил адрес Zcash Testnet.", "Әмиян Zcash сынақ мекенжайын қабылдамады."),
    "Unexpected Zallet payment data.": ("Некорректные данные платежа от Zallet.", "Zallet төлем деректері жарамсыз."),
    "Unexpected Zallet transaction response.": ("Некорректный ответ Zallet по операциям.", "Операциялар бойынша Zallet жауабы жарамсыз."),
    "Unexpected unified receiver response from Zebra.": ("Некорректный ответ Zebra по единому адресу.", "Біріктірілген мекенжай бойынша Zebra жауабы жарамсыз."),
    "Use a supported Testnet Unified, Sapling or transparent address.": ("Используйте поддерживаемый единый, Sapling или прозрачный адрес Testnet.", "Сынақ желісінің қолдау көрсетілетін біріктірілген, Sapling немесе ашық мекенжайын пайдаланыңыз."),
    "This HTTPS destination is not enabled in the server allowlist.": ("Этот HTTPS-адрес отсутствует в списке разрешённых сервером.", "Бұл HTTPS мекенжайы сервер рұқсат еткен тізімде жоқ."),
    "This destination already has a webhook.": ("Для этого адреса уже создан вебхук.", "Бұл мекенжай үшін webhook бар."),
    "Webhook not found.": ("Вебхук не найден.", "Webhook табылмады."),
    "Request body is too large.": ("Запрос слишком большой.", "Сұрау көлемі тым үлкен."),
    "Origin rejected.": ("Источник запроса отклонён.", "Сұрау көзі қабылданбады."),
    "Too many requests. Try again in a minute.": ("Слишком много запросов. Повторите через минуту.", "Сұраулар тым көп. Бір минуттан соң қайталаңыз."),
    "ShieldPay could not complete this request.": ("ShieldPay не смог выполнить запрос.", "ShieldPay сұрауды орындай алмады."),
    "Not Found": ("Страница не найдена.", "Бет табылмады."),
    "Method Not Allowed": ("Метод запроса не поддерживается.", "Сұрау әдісіне қолдау көрсетілмейді."),
}

FIELDS = {
    "email": ("Почта", "Пошта"), "password": ("Пароль", "Құпиясөз"),
    "code": ("Код", "Код"), "role": ("Роль", "Рөл"), "title": ("Название", "Атауы"),
    "name": ("Название", "Атауы"), "amount": ("Сумма", "Сома"),
    "recipient": ("Получатель", "Алушы"), "address": ("Адрес", "Мекенжай"),
    "description": ("Описание", "Сипаттама"), "hours": ("Срок действия", "Жарамдылық мерзімі"),
    "days": ("Дни", "Күн"), "currency": ("Валюта", "Валюта"), "question": ("Вопрос", "Сұрақ"),
    "endpoint": ("Адрес доставки", "Жеткізу мекенжайы"), "token": ("Код", "Код"),
    "stock": ("Запас", "Қор"), "report_hour": ("Час отчёта", "Есеп сағаты"),
}

VALIDATION = {
    "missing": ("Заполните обязательное поле.", "Міндетті өрісті толтырыңыз."),
    "string_too_short": ("Введите не менее {min_length} символов.", "Кемінде {min_length} таңба енгізіңіз."),
    "string_too_long": ("Введите не более {max_length} символов.", "{max_length} таңбадан асырмаңыз."),
    "greater_than_equal": ("Введите число не меньше {ge}.", "Кемінде {ge} санын енгізіңіз."),
    "less_than_equal": ("Введите число не больше {le}.", "{le} санынан асырмаңыз."),
    "int_parsing": ("Введите целое число.", "Бүтін сан енгізіңіз."),
    "literal_error": ("Выберите допустимое значение.", "Рұқсат етілген мәнді таңдаңыз."),
    "string_pattern_mismatch": ("Проверьте формат значения.", "Мәннің пішімін тексеріңіз."),
    "extra_forbidden": ("Лишнее поле.", "Артық өріс."),
}


def language(request):
    for value in (request.headers.get("x-shieldpay-language"), request.cookies.get("shieldpay_language")):
        if value in {"en", "ru", "kk"}:
            return value
    return "en"


def index(locale):
    return 0 if locale == "ru" else 1


def translated(message, locale):
    if locale == "en" or not isinstance(message, str):
        return message
    known = ERRORS.get(message)
    return known[index(locale)] if known else message


def validation_details(items, locale):
    for item in items:
        field = str(item["loc"][-1])
        if locale == "en":
            yield {"field": field, "message": item["msg"]}
            continue
        i = index(locale)
        rule = VALIDATION.get(item["type"])
        specific = ERRORS.get(str(item.get("ctx", {}).get("error", "")))
        message = (rule[i].format(**item.get("ctx", {})) if rule else specific[i] if specific else
                   ("Проверьте введённое значение.", "Енгізілген мәнді тексеріңіз.")[i])
        yield {"field": FIELDS.get(field, ("Поле", "Өріс"))[i], "message": message}

DOCUMENT_LABELS = {
    "receipt": ("Квитанция", "Түбіртек"), "financial report": ("Финансовый отчёт", "Қаржы есебі"),
    "Invoice": ("Счёт", "Шот"), "Recipient": ("Получатель", "Алушы"),
    "Invoice ID": ("Идентификатор счёта", "Шот идентификаторы"), "Reference": ("Номер", "Нөмірі"),
    "Created": ("Создан", "Жасалды"), "Requested": ("К оплате", "Төленетін сома"),
    "Received": ("Получено", "Алынды"), "Status": ("Статус", "Күйі"),
    "UTC period": ("Период UTC", "UTC кезеңі"), "Confirmed income": ("Подтверждённый доход", "Расталған кіріс"),
    "Confirmed expenses": ("Подтверждённые расходы", "Расталған шығыс"),
    "Average confirmed payment": ("Средний подтверждённый платёж", "Расталған төлемнің орташа сомасы"),
    "Projected 30-day revenue": ("Прогноз выручки на 30 дней", "30 күндік түсім болжамы"),
    "Invoice status by creation date": ("Статус счетов по дате создания", "Жасалған күн бойынша шоттардың күйі"),
    "Pending": ("Ожидает", "Күтілуде"), "Confirming": ("Подтверждается", "Расталуда"),
    "Paid": ("Оплачен", "Төленді"), "Underpaid": ("Недоплата", "Толық төленбеді"), "Overpaid": ("Переплата", "Артық төленді"),
    "Expired": ("Истёк", "Мерзімі өтті"), "Cancelled": ("Отменён", "Бас тартылды"),
    "Forecast uses the daily average income during the selected period.": (
        "Прогноз основан на среднем дневном доходе за выбранный период.",
        "Болжам таңдалған кезеңдегі орташа күндік кіріске негізделген.",
    ),
    "Outgoing activity is recorded in your external wallet.": (
        "Исходящие операции отображаются во внешнем кошельке.", "Шығыс операциялары сыртқы әмиянда көрсетіледі.",
    ),
    "ShieldPay application receipt. Zcash provides on-chain transaction privacy.": (
        "Квитанция ShieldPay. Приватность транзакции в сети обеспечивает Zcash.",
        "ShieldPay түбіртегі. Желідегі транзакция құпиялығын Zcash қамтамасыз етеді.",
    ),
}


def document_label(label, locale):
    if locale == "en":
        return label
    return DOCUMENT_LABELS.get(label, (label, label))[index(locale)]


def document_amount(value, locale):
    return value if locale == "en" else value.replace(".", ",")
