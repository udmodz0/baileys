/**
 * Standalone module containing 20 WhatsApp Lottie sticker payloads and example code
 */
// මේක example එකක් මේකේ තියෙන stkr ලබන මාසේ expire වෙයි 🫠. මගේ baileys එකට මාරු වෙලා ඉන්න. ඒකෙන් stkr යවන්න හදල දෙන්නම් 🥰
// keep credits to udmodz


const crypto = require('crypto');

const PREMIUM_STICKERS = [
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/798460390_2220910898496612_6790022047106621020_n.enc?ccb=11-4&oh=01_Q5Aa6QE81Zjew676fiVPVY3wjCDg1NAfR8-B4ALF5ON4TKSoZg&oe=6B3EF461&_nc_sid=5e03e0&mms3=true",
        fileSha256: "I5MRWHACCwV370RPqC1ftTADp/51bBRjbv53zP5JJHo=",
        fileEncSha256: "izIwNluQJDE0aIxLvkTZ7KZdAb/N5mI2aeg9DAacjc8=",
        mediaKey: "ys4E9hRyiOVHqdY7I2Nnt3cFAWgTkDGTgS0mnUTNJHQ=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/798460390_2220910898496612_6790022047106621020_n.enc?ccb=11-4&oh=01_Q5Aa6QE81Zjew676fiVPVY3wjCDg1NAfR8-B4ALF5ON4TKSoZg&oe=6B3EF461&_nc_sid=5e03e0",
        fileLength: "78288",
        mediaKeyTimestamp: "1796698537",
        isAnimated: true,
        stickerSentTs: "1796698607418",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/946220600_2972544123117937_6577392102816869639_n.enc?ccb=11-4&oh=01_Q5Aa6QGBbMcaRvmRHmoRjpBFt1QttudMhAGZud7AdfhJD5O1Ag&oe=6B3EDE22&_nc_sid=5e03e0&mms3=true",
        fileSha256: "kXj7o1d4ThObHLtCoJVo5qzobhHWDVHQ3NctlmG/yPc=",
        fileEncSha256: "zI5M6tVJLrn/yMwCpBW4UrLp9fLtnpkZSAupNGohyfM=",
        mediaKey: "DtXTkdyiBtCte1ATnCn5oukJ6hekOWEaTFni3bpsuE4=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/946220600_2972544123117937_6577392102816869639_n.enc?ccb=11-4&oh=01_Q5Aa6QGBbMcaRvmRHmoRjpBFt1QttudMhAGZud7AdfhJD5O1Ag&oe=6B3EDE22&_nc_sid=5e03e0",
        fileLength: "22712",
        mediaKeyTimestamp: "1796698708",
        isAnimated: true,
        stickerSentTs: "1796698708217",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/830871825_1459756710283862_6461990516433979303_n.enc?ccb=11-4&oh=01_Q5Aa6QEdhVg09GfAcOR3DnPlhP9zkKbToho1H7Gnx2uKqiuyFA&oe=6B3EF4FA&_nc_sid=5e03e0&mms3=true",
        fileSha256: "7k+pQLt3ABkKBP1PH0dY064rOuttschBOE8t1mvf9Mo=",
        fileEncSha256: "wxTnTu4acXd9EPxhZ9q4SkyXiz3gPbk7Z+9TFZsA0kg=",
        mediaKey: "OXB/ErxxeyaDDyWH8tw78iv8qSeOMPLADkwSVDSSKyk=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/830871825_1459756710283862_6461990516433979303_n.enc?ccb=11-4&oh=01_Q5Aa6QEdhVg09GfAcOR3DnPlhP9zkKbToho1H7Gnx2uKqiuyFA&oe=6B3EF4FA&_nc_sid=5e03e0",
        fileLength: "39109",
        mediaKeyTimestamp: "1796633964",
        isAnimated: true,
        stickerSentTs: "1796698709073",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/947591322_2448987652572264_7668514885316420735_n.enc?ccb=11-4&oh=01_Q5Aa6QFMJNyeAtuL7p5_gMzzTXUxrh94B3-nO5pxPq8lJ9owSw&oe=6B3EE94A&_nc_sid=5e03e0&mms3=true",
        fileSha256: "mWThyAPJhtNZs9C+gRz6GDazESSH54WZo8reyapORQc=",
        fileEncSha256: "r12SypR1ik72/340r3CEkpMPXM091o1DtG5YxrzhBcA=",
        mediaKey: "bxu+S9EGqpOTLvvHasIrNfpB5BTyapBzHzK6zzl9914=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/947591322_2448987652572264_7668514885316420735_n.enc?ccb=11-4&oh=01_Q5Aa6QFMJNyeAtuL7p5_gMzzTXUxrh94B3-nO5pxPq8lJ9owSw&oe=6B3EE94A&_nc_sid=5e03e0",
        fileLength: "25731",
        mediaKeyTimestamp: "1796698713",
        isAnimated: true,
        stickerSentTs: "1796698711451",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/945778892_1808454883720827_6372996775493887011_n.enc?ccb=11-4&oh=01_Q5Aa6QEYbOIwTFewK2SAya9CsIl3n_bLaaeq_IP8kIII_27sdg&oe=6B3EE0EE&_nc_sid=5e03e0&mms3=true",
        fileSha256: "8P2t3I5PIncewAh+ptM8lP7L4DxZ8HI6Tre0fS6FI2s=",
        fileEncSha256: "rSHgRiMzeXXviy7qsULux78Cs8mF7M4vCGyO5dua1MQ=",
        mediaKey: "nmfG1jegtyAl+7QQiCE2OFGxLEUoRa80zy/i4WNspBM=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/945778892_1808454883720827_6372996775493887011_n.enc?ccb=11-4&oh=01_Q5Aa6QEYbOIwTFewK2SAya9CsIl3n_bLaaeq_IP8kIII_27sdg&oe=6B3EE0EE&_nc_sid=5e03e0",
        fileLength: "74312",
        mediaKeyTimestamp: "1796698714",
        isAnimated: true,
        stickerSentTs: "1796698711767",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/798517455_4486345241578944_6836823994313387587_n.enc?ccb=11-4&oh=01_Q5Aa6QHidsTEHX-1CLTGCs1hdyZoRZUy47HhQ_1hETtdcWdh3w&oe=6B3EC721&_nc_sid=5e03e0&mms3=true",
        fileSha256: "tf+P+tvSvYGaJx6tnJn9VM5kAUEjgFs4wFCf2W87JF0=",
        fileEncSha256: "J4oDWsmU6hsdXgVfWRfYxTDBC9nS5ppor/2YrW0uKw8=",
        mediaKey: "cAbPGXVI5iVfI4TtivURCcAuAsNeMeVxuFhdI+3SsDc=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/798517455_4486345241578944_6836823994313387587_n.enc?ccb=11-4&oh=01_Q5Aa6QHidsTEHX-1CLTGCs1hdyZoRZUy47HhQ_1hETtdcWdh3w&oe=6B3EC721&_nc_sid=5e03e0",
        fileLength: "26606",
        mediaKeyTimestamp: "1796698716",
        isAnimated: true,
        stickerSentTs: "1796698713922",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/819658717_1782562722847868_4579764411838737297_n.enc?ccb=11-4&oh=01_Q5Aa6QF3h8bw5flkK5zwHERzfCPBmdA3uFO-02d0KAmPLdFCTw&oe=6B3EE698&_nc_sid=5e03e0&mms3=true",
        fileSha256: "6LX7QNUNXrFrcUAG4gj8T9vk4jO2CUrXOxeSyRbLqDc=",
        fileEncSha256: "ZSOnPhIcPYfow1pG5gvk+xER3GHguA+leNMVVBcqMNc=",
        mediaKey: "rLVmWY9PjnSdPhVbbes+AjCoqj2+5KKejXRFLqne+Y4=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/819658717_1782562722847868_4579764411838737297_n.enc?ccb=11-4&oh=01_Q5Aa6QF3h8bw5flkK5zwHERzfCPBmdA3uFO-02d0KAmPLdFCTw&oe=6B3EE698&_nc_sid=5e03e0",
        fileLength: "78990",
        mediaKeyTimestamp: "1796702359",
        isAnimated: true,
        stickerSentTs: "1796702421000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/814948394_949473114797706_735651295760301743_n.enc?ccb=11-4&oh=01_Q5Aa6QF02xlMZHPZ0f9A5mx_hJ4g4iZmLRE8wNIqY-2sKODXCw&oe=6B3EEE95&_nc_sid=5e03e0&mms3=true",
        fileSha256: "NyFnEzdDNmtGz+VE/C9lg1n0BgaGc2fenesYVJu6sgk=",
        fileEncSha256: "zIQfG5Pl22U1cvZ78QTx39ctqaI9Djf/6qaCQSeYK6E=",
        mediaKey: "S1q/SqAxKwz+pNpH62+DAbkOOepSz/lYTyhjz/VXWUY=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/814948394_949473114797706_735651295760301743_n.enc?ccb=11-4&oh=01_Q5Aa6QF02xlMZHPZ0f9A5mx_hJ4g4iZmLRE8wNIqY-2sKODXCw&oe=6B3EEE95&_nc_sid=5e03e0",
        fileLength: "233693",
        mediaKeyTimestamp: "1796702357",
        isAnimated: true,
        stickerSentTs: "1796702426000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/828332702_1467394645506012_1098848796833887582_n.enc?ccb=11-4&oh=01_Q5Aa6QEd1xFQv75sCu1GaQl2Y5cRR5YcwaNT4cQ0o8fj7QXIhg&oe=6B3EE8EE&_nc_sid=5e03e0&mms3=true",
        fileSha256: "eYLsbB12Gn0GahGiUASny7scdeFdZFYUqjvlM+50roE=",
        fileEncSha256: "EQ4VZTkB0mATnfTBbS0+P7c0JlAalsmHUTQxwJ86ZBo=",
        mediaKey: "fGUSfLjZs8BzegyfTYp/zMTt1O+hR/qvpX2CNgJ6kYM=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/828332702_1467394645506012_1098848796833887582_n.enc?ccb=11-4&oh=01_Q5Aa6QEd1xFQv75sCu1GaQl2Y5cRR5YcwaNT4cQ0o8fj7QXIhg&oe=6B3EE8EE&_nc_sid=5e03e0",
        fileLength: "268471",
        mediaKeyTimestamp: "1796633899",
        isAnimated: true,
        stickerSentTs: "1796702434000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/951184762_1622349159933119_68058430243997081_n.enc?ccb=11-4&oh=01_Q5Aa6QG3C9xPsvhfe90ZPvK354FKFWbKwP9shcab7JjIImOnoA&oe=6B3EE5FE&_nc_sid=5e03e0&mms3=true",
        fileSha256: "X/nfe79ZYyU5ySsWWhhwm2sgwH1G0fZe6WfJ8vwXXU8=",
        fileEncSha256: "MwHPUxvQDygmxuSj7eU2obxyxlhohdsFapt6TSzODAs=",
        mediaKey: "vaQ2ZEceYYlAWFUWoYkwz5Z776kn6dDJXQOKKrtM4Ac=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/951184762_1622349159933119_68058430243997081_n.enc?ccb=11-4&oh=01_Q5Aa6QG3C9xPsvhfe90ZPvK354FKFWbKwP9shcab7JjIImOnoA&oe=6B3EE5FE&_nc_sid=5e03e0",
        fileLength: "85656",
        mediaKeyTimestamp: "1796702366",
        isAnimated: true,
        stickerSentTs: "1796702434000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/818321299_29662614340036973_5313136496538178499_n.enc?ccb=11-4&oh=01_Q5Aa6QGVcckGyMJ7Jr4SkaCJg25fz8y1uCA4a8Hiq75fZBbTHQ&oe=6B3EE86C&_nc_sid=5e03e0&mms3=true",
        fileSha256: "pIb1KEg0V/7HHcRlIl+XysqxShskEfn9+C4xjqKW1qg=",
        fileEncSha256: "wzuhz0qCCs/mZi9dwC/2WMVhski5zBCKJxvKPsbhGys=",
        mediaKey: "HcYwwIdQgF+rMVSoJW1T90bIa3DJEoaCasiFzQINuKY=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/818321299_29662614340036973_5313136496538178499_n.enc?ccb=11-4&oh=01_Q5Aa6QGVcckGyMJ7Jr4SkaCJg25fz8y1uCA4a8Hiq75fZBbTHQ&oe=6B3EE86C&_nc_sid=5e03e0",
        fileLength: "97267",
        mediaKeyTimestamp: "1796702361",
        isAnimated: true,
        stickerSentTs: "1796702435000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/831453293_2566187850538933_7916003022994535506_n.enc?ccb=11-4&oh=01_Q5Aa6QEH32kiucFR064ghEtfVV_CC_hM3rGg2CHYAfwPdv6hUQ&oe=6B3EF627&_nc_sid=5e03e0&mms3=true",
        fileSha256: "a44i1t6lk7KxiOJz+R4V3Zpp151opxwJXtFXEvCtCaU=",
        fileEncSha256: "mwm19pnP2iLN4mujJHcofrqbWGxD1a2GtSijk/pAulc=",
        mediaKey: "Z/ZWRKoisjwkHbu5a9ZQI2zoaaR8rKgmYxJX8s1CJeE=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/831453293_2566187850538933_7916003022994535506_n.enc?ccb=11-4&oh=01_Q5Aa6QEH32kiucFR064ghEtfVV_CC_hM3rGg2CHYAfwPdv6hUQ&oe=6B3EF627&_nc_sid=5e03e0",
        fileLength: "88576",
        mediaKeyTimestamp: "1796702363",
        isAnimated: true,
        stickerSentTs: "1796702435000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/827553453_1111095998631924_4559272110473429877_n.enc?ccb=11-4&oh=01_Q5Aa6QGTHs-eRXrxnAycHN6yVlKLPebdJUuoLNz4LIvxeXvUGA&oe=6B3EDCDD&_nc_sid=5e03e0&mms3=true",
        fileSha256: "pIb1KEg0V/7HHcRlIl+XysqxShskEfn9+C4xjqKW1qg=",
        fileEncSha256: "+z20J4XFPCEOcT4bVygQdAqxwsquusdu43gUdspDEio=",
        mediaKey: "WPtbwUX/s00yuWvqvzdvybQk1WSqFi7jB8KDMEqDRvQ=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/827553453_1111095998631924_4559272110473429877_n.enc?ccb=11-4&oh=01_Q5Aa6QGTHs-eRXrxnAycHN6yVlKLPebdJUuoLNz4LIvxeXvUGA&oe=6B3EDCDD&_nc_sid=5e03e0",
        fileLength: "97267",
        mediaKeyTimestamp: "1796702389",
        isAnimated: true,
        stickerSentTs: "1796702436000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/800247071_3203579366513814_5897842651606122122_n.enc?ccb=11-4&oh=01_Q5Aa6QEZAl79VQ-OzDY48XLM2q9HI6eXdcUTIeYvLmpJWl0I-Q&oe=6B3ED7AA&_nc_sid=5e03e0&mms3=true",
        fileSha256: "X/nfe79ZYyU5ySsWWhhwm2sgwH1G0fZe6WfJ8vwXXU8=",
        fileEncSha256: "KOTQeIuYIFb+oP1pODbPYii9jYbFu7m51G636dDNuLY=",
        mediaKey: "ueSDg2PNxrdjbekbrOXf5ul2/0lCkBS5GUp/ccc8ANY=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/800247071_3203579366513814_5897842651606122122_n.enc?ccb=11-4&oh=01_Q5Aa6QEZAl79VQ-OzDY48XLM2q9HI6eXdcUTIeYvLmpJWl0I-Q&oe=6B3ED7AA&_nc_sid=5e03e0",
        fileLength: "85656",
        mediaKeyTimestamp: "1796702392",
        isAnimated: true,
        stickerSentTs: "1796702437000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/814950052_1155124617226587_814131381391049812_n.enc?ccb=11-4&oh=01_Q5Aa6QF8dMy4bpCqdfHI8LSruTzrKxsftTxDUvuKXcMM3xMn7A&oe=6B3EEF75&_nc_sid=5e03e0&mms3=true",
        fileSha256: "jXoVP137WaRzHieUa8VuPFCt8VBvJ19bMh7QqJ337BQ=",
        fileEncSha256: "aA3NqNLjpXL7LxnTVgE1u5h5JT/2XhGPF/BJ7yhh4UA=",
        mediaKey: "5I4PAkYStWZaDrK1e3ZiSznolhFjMC34VF0MVHVG2E8=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/814950052_1155124617226587_814131381391049812_n.enc?ccb=11-4&oh=01_Q5Aa6QF8dMy4bpCqdfHI8LSruTzrKxsftTxDUvuKXcMM3xMn7A&oe=6B3EEF75&_nc_sid=5e03e0",
        fileLength: "203306",
        mediaKeyTimestamp: "1796702403",
        isAnimated: true,
        stickerSentTs: "1796702438000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/825804211_1655121279747550_7581682594971396207_n.enc?ccb=11-4&oh=01_Q5Aa6QEdEUc9SYdwZHjL8NwPc-sG93DnD7-i-IfnCftpi8qDJA&oe=6B3EFE52&_nc_sid=5e03e0&mms3=true",
        fileSha256: "1unQF42P5xQFZRiKOewSL40eO+QeXlA+nWIf5eGQm/g=",
        fileEncSha256: "UN+yA1L6pEWIEOH/dRLLeCOc3LAJ5UWK1YMbRg3onpk=",
        mediaKey: "QEznTZnzLnUuKja6t5i2MJttbPpOa+FC8iesbreC3+U=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/825804211_1655121279747550_7581682594971396207_n.enc?ccb=11-4&oh=01_Q5Aa6QEdEUc9SYdwZHjL8NwPc-sG93DnD7-i-IfnCftpi8qDJA&oe=6B3EFE52&_nc_sid=5e03e0",
        fileLength: "52832",
        mediaKeyTimestamp: "1796702400",
        isAnimated: true,
        stickerSentTs: "1796702438000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/831376494_3241116392764050_4056581462636987241_n.enc?ccb=11-4&oh=01_Q5Aa6QG7yRv1-Q7xRCyeF1KfYNRE8g9N_pmL5c4em7IBvUVfoA&oe=6B3F00B9&_nc_sid=5e03e0&mms3=true",
        fileSha256: "5omcu98nzRTCdEKPIl51Z+fdcM9XSJmIvm8J/pnB/zQ=",
        fileEncSha256: "xyMTEIoN6yC7tEudu/5m/5A5QWy401wOu+2u/BiDo44=",
        mediaKey: "4jK0bdPmW+BFmEL1DVF97zFoff33mDi6ymVzEcXsr+0=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/831376494_3241116392764050_4056581462636987241_n.enc?ccb=11-4&oh=01_Q5Aa6QG7yRv1-Q7xRCyeF1KfYNRE8g9N_pmL5c4em7IBvUVfoA&oe=6B3F00B9&_nc_sid=5e03e0",
        fileLength: "60668",
        mediaKeyTimestamp: "1796702396",
        isAnimated: true,
        stickerSentTs: "1796702440000",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/797744158_2202631457128525_6986080636329583595_n.enc?ccb=11-4&oh=01_Q5Aa6QH6GsvSlGXdQXHiKonGpODDj1C-tLbT_r-AluCWGoUfRQ&oe=6B3EDE52&_nc_sid=5e03e0&mms3=true",
        fileSha256: "9BHEMv07ywjVE19J8pmWNmQLccqc+HNdFyx1iDrF1YI=",
        fileEncSha256: "snj6AjProwoYRXJF9DzxCMOEKZDSS6R9Izlqj0IGgj8=",
        mediaKey: "DFNKQhfltKK+MAxAVnOTM/BugAJegkIyXNSg7hH7p+o=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/797744158_2202631457128525_6986080636329583595_n.enc?ccb=11-4&oh=01_Q5Aa6QH6GsvSlGXdQXHiKonGpODDj1C-tLbT_r-AluCWGoUfRQ&oe=6B3EDE52&_nc_sid=5e03e0",
        fileLength: "216979",
        mediaKeyTimestamp: "1796702695",
        isAnimated: true,
        stickerSentTs: "1796702684166",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/798460338_1616955423565268_5911550270597643821_n.enc?ccb=11-4&oh=01_Q5Aa6QEyF7eD0_oqFX-OLSMt4J8g0fTaSmKzPw71tZwWQWnVAw&oe=6B3EE2A6&_nc_sid=5e03e0&mms3=true",
        fileSha256: "I6U8umQSPa7Glh3Qf7yJHqxeltus6WozYtX9hhiNM4I=",
        fileEncSha256: "JmW6jPlpCoMhM0XBcjWn/uxuadBi+zUBZP7UPIMbYuU=",
        mediaKey: "YX5CGSVICXXyjuGxJssrT4M5e78p7mot+7XYgcOF76k=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/798460338_1616955423565268_5911550270597643821_n.enc?ccb=11-4&oh=01_Q5Aa6QEyF7eD0_oqFX-OLSMt4J8g0fTaSmKzPw71tZwWQWnVAw&oe=6B3EE2A6&_nc_sid=5e03e0",
        fileLength: "31438",
        mediaKeyTimestamp: "1796703544",
        isAnimated: true,
        stickerSentTs: "1796703543411",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/809167051_1125179697006731_5699366899940947243_n.enc?ccb=11-4&oh=01_Q5Aa6QFczH-ZwJBC_mi2sCX9okYpu7-lgzCWmqtUhoGefdJdlg&oe=6B3F09EC&_nc_sid=5e03e0&mms3=true",
        fileSha256: "wNNQA8ViHeofne8GekNRxUj0xqCsCNh7tPO/PlqfnHo=",
        fileEncSha256: "dgdImxgKN5GE0EeHVajDJPJskvtqg46tpOUif1Cl1Vo=",
        mediaKey: "waLlTKeZQkT6e5XQ9dPFMkf3HtNAcUWZKs1OlFqNjc8=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/809167051_1125179697006731_5699366899940947243_n.enc?ccb=11-4&oh=01_Q5Aa6QFczH-ZwJBC_mi2sCX9okYpu7-lgzCWmqtUhoGefdJdlg&oe=6B3F09EC&_nc_sid=5e03e0",
        fileLength: "25222",
        mediaKeyTimestamp: "1796703548",
        isAnimated: true,
        stickerSentTs: "1796703547995",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/828083733_1529640609070925_3078844240600999191_n.enc?ccb=11-4&oh=01_Q5Aa6QErdoEHyA_aG-AZp-gasMB53I5EQYLdA0EkMYjBLUkoZg&oe=6B3EEBC6&_nc_sid=5e03e0&mms3=true",
        fileSha256: "8Mag+RA2FEyIewy6O7MgTvLaYzgN85ZL4OPGV0SXUCI=",
        fileEncSha256: "FP4nuuT/SczT1W7SwUMPaCzfi46vSNHb4xt6eAKtyQM=",
        mediaKey: "ObBbTmk0OCgKXXHTxHzc+IWghnxeROMpuoZKWoikYhs=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/828083733_1529640609070925_3078844240600999191_n.enc?ccb=11-4&oh=01_Q5Aa6QErdoEHyA_aG-AZp-gasMB53I5EQYLdA0EkMYjBLUkoZg&oe=6B3EEBC6&_nc_sid=5e03e0",
        fileLength: "82789",
        mediaKeyTimestamp: "1796703552",
        isAnimated: true,
        stickerSentTs: "1796703551554",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    },
    {
        url: "https://mmg.whatsapp.net/v/t62.15575-24/809038570_4574321382809348_1936224877608299101_n.enc?ccb=11-4&oh=01_Q5Aa6QF8PrGP1HM2TK1sDqbX0Qzy8UlFJkMq4MQv212shfPlxg&oe=6B3EF6FF&_nc_sid=5e03e0&mms3=true",
        fileSha256: "H/9VBVA/QaKePBo7OUwvHNSDF81l0/Rhza8wWYmZLKc=",
        fileEncSha256: "apOYhLJRic77vX3SMNPxL+YMVTS7tuL4d2y1M706mzE=",
        mediaKey: "DRSxnQM2nAoRRc98BpL9mx6nxoej37RQq6dHvpDBQg0=",
        mimetype: "application/was",
        height: 64,
        width: 64,
        directPath: "/v/t62.15575-24/809038570_4574321382809348_1936224877608299101_n.enc?ccb=11-4&oh=01_Q5Aa6QF8PrGP1HM2TK1sDqbX0Qzy8UlFJkMq4MQv212shfPlxg&oe=6B3EF6FF&_nc_sid=5e03e0",
        fileLength: "45710",
        mediaKeyTimestamp: "1796703563",
        isAnimated: true,
        stickerSentTs: "1796703563027",
        isAvatar: false,
        isAiSticker: false,
        isLottie: true
    }
];

function extractQuotedContext(mek, chatJid) {
    const msg = mek?.message;
    if (!msg) return null;

    const unwrapped =
        msg.viewOnceMessage?.message ||
        msg.viewOnceMessageV2?.message ||
        msg.viewOnceMessageV2Extension?.message ||
        msg.ephemeralMessage?.message ||
        msg.documentWithCaptionMessage?.message ||
        msg;

    const candidateContexts = [
        unwrapped?.extendedTextMessage?.contextInfo,
        unwrapped?.imageMessage?.contextInfo,
        unwrapped?.videoMessage?.contextInfo,
        unwrapped?.audioMessage?.contextInfo,
        unwrapped?.documentMessage?.contextInfo,
        unwrapped?.stickerMessage?.contextInfo,
        unwrapped?.buttonsResponseMessage?.contextInfo,
        unwrapped?.listResponseMessage?.contextInfo,
        unwrapped?.templateButtonReplyMessage?.contextInfo,
        msg?.extendedTextMessage?.contextInfo,
        msg?.imageMessage?.contextInfo,
        msg?.videoMessage?.contextInfo,
        msg?.stickerMessage?.contextInfo
    ];

    const ctx = candidateContexts.find((c) => c && c.stanzaId && c.quotedMessage);
    if (!ctx) return null;

    const participant =
        ctx.participant ||
        (chatJid && chatJid.endsWith('@g.us') ? undefined : chatJid);

    return {
        stanzaId: ctx.stanzaId,
        ...(participant ? { participant } : {}),
        quotedMessage: ctx.quotedMessage
    };
}

function buildLottieStickerEnvelope(sticker, quotedContext = null) {
    const stickerMessage = {
        url: sticker.url,
        fileSha256: Buffer.from(sticker.fileSha256, 'base64'),
        fileEncSha256: Buffer.from(sticker.fileEncSha256, 'base64'),
        mediaKey: Buffer.from(sticker.mediaKey, 'base64'),
        mimetype: sticker.mimetype || 'application/was',
        height: sticker.height || 64,
        width: sticker.width || 64,
        directPath: sticker.directPath,
        fileLength: String(sticker.fileLength),
        mediaKeyTimestamp: String(sticker.mediaKeyTimestamp || Math.floor(Date.now() / 1000)),
        isAnimated: Boolean(sticker.isAnimated),
        stickerSentTs: String(sticker.stickerSentTs || Date.now()),
        isAvatar: Boolean(sticker.isAvatar),
        isAiSticker: Boolean(sticker.isAiSticker),
        isLottie: sticker.isLottie !== undefined ? Boolean(sticker.isLottie) : true
    };

    if (quotedContext) {
        stickerMessage.contextInfo = {
            stanzaId: quotedContext.stanzaId,
            ...(quotedContext.participant ? { participant: quotedContext.participant } : {}),
            quotedMessage: quotedContext.quotedMessage
        };
    }

    return {
        messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2,
            messageSecret: crypto.randomBytes(32)
        },
        lottieStickerMessage: {
            message: {
                stickerMessage
            }
        }
    };
}

function getSticker(stickerNumber = null) {
    if (stickerNumber !== undefined && stickerNumber !== null && stickerNumber !== '') {
        const num = typeof stickerNumber === 'number'
            ? stickerNumber
            : parseInt(String(stickerNumber).trim(), 10);

        if (!Number.isNaN(num) && num >= 1 && num <= PREMIUM_STICKERS.length) {
            return { sticker: PREMIUM_STICKERS[num - 1], number: num, isRandom: false };
        }
    }

    const idx = Math.floor(Math.random() * PREMIUM_STICKERS.length);
    return { sticker: PREMIUM_STICKERS[idx], number: idx + 1, isRandom: true };
}

async function sendSticker(sock, jid, stickerNumber = null, options = {}) {
    if (!sock || typeof sock.relayMessage !== 'function') {
        throw new Error('Baileys client with relayMessage() is required');
    }
    if (!jid) {
        throw new Error('Target JID is required');
    }

    const { mek = null, deleteTrigger = false } = options;
    const { sticker, number, isRandom } = getSticker(stickerNumber);
    const quotedContext = mek ? extractQuotedContext(mek, jid) : null;
    const envelope = buildLottieStickerEnvelope(sticker, quotedContext);
    const messageId = crypto.randomBytes(16).toString('hex').toUpperCase();

    await sock.relayMessage(jid, envelope, { messageId });

    if (deleteTrigger && mek?.key) {
        await sock.sendMessage(jid, { delete: mek.key });
    }

    return { number, isRandom, messageId };
}

module.exports = {
    PREMIUM_STICKERS,
    getSticker,
    sendSticker
};
