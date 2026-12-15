"use strict";

const { deepEqual, equal, ok } = require("assert").strict;

const { TestEnvironment } = require("../env");

const nok = (actual, message) => equal(actual, false, message);

let env;
let visitCounter = 0;

const defaultLocale = "pl";
const defaultUrl = "https://example.com/";
const languageFile = {
  nativeNames: {
    [defaultLocale]: `[${defaultLocale}]`
  }
};
const moduleEWE = "@eyeo/webext-ad-filtering-solution";
const uiLocale = "en";

const defaultGlobals = {
  browser: {
    i18n: {
      getMessage: (name, args) => `[${name}-${args}]`,
      getUILanguage: () => uiLocale
    },
    runtime: {
      getPlatformInfo: async () => ({ os: "unix" })
    },
    scripting: {
      executeScript: async () => [{ result: defaultLocale }]
    },
    tabs: {
      detectLanguage: async () => defaultLocale,
      get: async () => ({ url: "" })
    },
    webNavigation: {
      onCompleted: {
        addListener(listener) {
          listener({ frameId: 0, tabId: 1, url: defaultUrl });
          listener({ frameId: 0, tabId: 2, url: defaultUrl });
          listener({ frameId: 0, tabId: 3, url: defaultUrl });
        }
      }
    }
  },
  URL: class {
    get hostname() {
      return `${visitCounter++ % 5}.example.pl`;
    }
  }
};

const defaultModules = {
  [moduleEWE]: {
    notifications: {
      addNotification() {},
      async showNext() {}
    },
    subscriptions: {
      getRecommendations() {
        return [
          {
            languages: [defaultLocale],
            type: "ads",
            url: "http://example.com/pl.txt"
          }
        ];
      },
      getSubscriptions: async () => [],
      has: () => false
    }
  },
  "storage/session": {
    SessionStorage: class {
      constructor() {
        return new Map();
      }
    }
  },
  "../data/locales.json": languageFile,
  "../src/info/background": {
    info: {
      application: "firefox"
    }
  },
  prefs: {
    Prefs: {
      recommend_language_subscriptions: true
    }
  }
};

async function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe("Test language filter list recommendation", () => {
  beforeEach(() => {
    env = new TestEnvironment({
      globals: defaultGlobals,
      modules: defaultModules
    });
  });

  afterEach(() => {
    env.restore();
    env = null;
  });

  it("Should load successfully", async () => {
    let addsListener = false;

    env.override(
      env.globals.browser.webNavigation.onCompleted,
      "addListener",
      () => {
        addsListener = true;
      }
    );

    const recommendLanguage = env.requireModule("../../lib/recommendLanguage");
    await wait(0);
    await recommendLanguage.start();

    ok(addsListener, "Navigation events listener installed");
  });

  it("Should not load for certain languages", async () => {
    let addsListener = false;

    env.override(env.globals.browser.i18n, "getUILanguage", () => "de");

    env.override(
      env.globals.browser.webNavigation.onCompleted,
      "addListener",
      () => {
        addsListener = true;
      }
    );

    const recommendLanguage = env.requireModule("../../lib/recommendLanguage");
    await wait(0);
    await recommendLanguage.start();

    nok(addsListener, "Navigation events listener installed");
  });

  it("Should not load on Opera", async () => {
    let addsListener = false;

    env.override(
      env.modules["../src/info/background"].info,
      "application",
      "opera"
    );

    env.override(
      env.globals.browser.webNavigation.onCompleted,
      "addListener",
      () => {
        addsListener = true;
      }
    );

    const recommendLanguage = env.requireModule("../../lib/recommendLanguage");
    await wait(0);
    await recommendLanguage.start();

    nok(addsListener, "Navigation events listener installed");
  });

  it("Should not load on Firefox Mobile", async () => {
    let addsListener = false;

    env.override(env.globals.browser.runtime, "getPlatformInfo", async () => ({
      os: "android"
    }));

    env.override(
      env.globals.browser.webNavigation.onCompleted,
      "addListener",
      () => {
        addsListener = true;
      }
    );

    const recommendLanguage = env.requireModule("../../lib/recommendLanguage");
    await wait(0);
    await recommendLanguage.start();

    nok(addsListener, "Navigation events listener installed");
  });

  it("Should be disabled if user opted out", () => {
    return new Promise((resolve, reject) => {
      let shown = false;

      env.setModules({
        prefs: {
          Prefs: {
            recommend_language_subscriptions: false
          }
        }
      });

      env.override(
        env.modules[moduleEWE].notifications,
        "addNotification",
        () => {
          shown = true;
        }
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(shown, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should show notification", () => {
    return new Promise((resolve, reject) => {
      let addedNotification = null;
      let notified = false;

      env.override(
        env.modules[moduleEWE].notifications,
        "addNotification",
        (notification) => {
          addedNotification = notification;
        }
      );
      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            ok(!!addedNotification, "Notification added");
            equal(
              addedNotification.id,
              "reclang-pl",
              "Notification uses appropriate ID"
            );
            equal(
              addedNotification.type,
              "information",
              "Notification uses appropriate information type"
            );
            equal(
              addedNotification.message,
              env.globals.browser.i18n.getMessage(
                "notification_recommendLanguage_message",
                [languageFile.nativeNames[defaultLocale]]
              ),
              "Notification uses appropriate translated message"
            );
            deepEqual(
              addedNotification.links,
              ["abp:subscribe:ads:pl"],
              "Notification uses appropriate subscribe link"
            );
            ok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification for other type of recommendation", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => {
          return [
            {
              languages: [defaultLocale],
              type: "other",
              url: "http://example.com/pl.txt"
            }
          ];
        }
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification on first visit", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification if third visit has different language", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(env.globals.browser.tabs, "detectLanguage", async (tabId) =>
        tabId === 3 ? "es" : defaultLocale
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown for different language");

            await listener({ frameId: 0, tabId: 4, url: defaultUrl });
            ok(notified, "Notification shown for same language");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification if explicit language differs from implicit", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.globals.browser.tabs,
        "detectLanguage",
        async () => "es"
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification for English", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules["../data/locales.json"], "nativeNames", {
        en: "[en]"
      });

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => {
          return [
            {
              languages: ["en"],
              type: "ads",
              url: "http://example.com/en.txt"
            }
          ];
        }
      );

      env.override(
        env.globals.browser.tabs,
        "detectLanguage",
        async () => "en"
      );

      env.override(env.globals.browser.scripting, "executeScript", async () => [
        { result: "en" }
      ]);

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification for language without recommendation", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => []
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification if filter list is already installed", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(env.modules[moduleEWE].subscriptions, "has", () => true);

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification if enough recommendations are installed", () => {
    return new Promise((resolve, reject) => {
      const recommendations = function* () {
        yield {
          languages: ["en"],
          type: "ads",
          url: "http://example.com/en.txt"
        };

        yield {
          languages: ["pl"],
          type: "ads",
          url: "http://example.com/pl.txt"
        };

        yield {
          languages: ["ru"],
          type: "ads",
          url: "http://example.com/ru.txt"
        };

        yield {
          languages: ["uk"],
          type: "ads",
          url: "http://example.com/uk.txt"
        };
      };

      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        recommendations
      );

      // All but the one for the visited language
      env.override(
        env.modules[moduleEWE].subscriptions,
        "getSubscriptions",
        async () =>
          [...recommendations()].filter(
            ({ languages }) => !languages.includes(defaultLocale)
          )
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification for hidden recommendation", () => {
    return new Promise((resolve, reject) => {
      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => [
          {
            hidden: true,
            languages: [defaultLocale],
            type: "ads",
            url: "http://example.com/pl.txt"
          }
        ]
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should check the recommendation that isn't hidden", () => {
    return new Promise((resolve, reject) => {
      const checkedUrls = [];

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => [
          {
            hidden: false,
            languages: [defaultLocale],
            type: "ads",
            url: "http://example.com/pl.txt"
          },
          {
            hidden: true,
            languages: [defaultLocale],
            type: "ads",
            url: "http://example.com/pl+easylist.txt"
          }
        ]
      );

      env.override(env.modules[moduleEWE].subscriptions, "has", (url) => {
        checkedUrls.push(url);
        return false;
      });

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            deepEqual(
              checkedUrls,
              ["http://example.com/pl.txt"],
              "Checked the recommendation that isn't hidden"
            );

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should use the recommendations at the time of the visit", () => {
    return new Promise((resolve, reject) => {
      let notified = false;
      let recommendations = [];

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => recommendations
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            recommendations = [
              {
                hidden: false,
                languages: [defaultLocale],
                type: "ads",
                url: "http://example.com/pl.txt"
              }
            ];
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            ok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not count filter lists that other installed ones require", () => {
    return new Promise((resolve, reject) => {
      const easylist = {
        id: "easylist",
        languages: ["en"],
        type: "ads",
        url: "http://example.com/en.txt"
      };
      const languageList = (locale) => ({
        id: locale,
        languages: [locale],
        requires: [easylist.id],
        type: "ads",
        url: `http://example.com/${locale}.txt`
      });
      const installed = [easylist, languageList("de"), languageList("ru")];

      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => [...installed, languageList(defaultLocale)]
      );

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getSubscriptions",
        async () => installed
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            // EasyList counts as part of the two language filter lists
            ok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });

  it("Should not show notification if a hidden filter list for the language is installed", () => {
    return new Promise((resolve, reject) => {
      const hiddenList = {
        hidden: true,
        languages: [defaultLocale],
        type: "ads",
        url: "http://example.com/pl.txt"
      };

      let notified = false;

      env.override(env.modules[moduleEWE].notifications, "showNext", () => {
        notified = true;
      });

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getRecommendations",
        () => [
          {
            hidden: false,
            languages: [defaultLocale],
            type: "ads",
            url: "http://example.com/pl+easylist.txt"
          },
          hiddenList
        ]
      );

      env.override(
        env.modules[moduleEWE].subscriptions,
        "getSubscriptions",
        async () => [hiddenList]
      );

      env.override(
        env.globals.browser.webNavigation.onCompleted,
        "addListener",
        async (listener) => {
          try {
            await listener({ frameId: 0, tabId: 1, url: defaultUrl });
            await listener({ frameId: 0, tabId: 2, url: defaultUrl });
            await listener({ frameId: 0, tabId: 3, url: defaultUrl });
            nok(notified, "Notification shown");

            resolve();
          } catch (ex) {
            reject(ex);
          }
        }
      );

      const recommendLanguage = env.requireModule(
        "../../lib/recommendLanguage"
      );
      recommendLanguage.start();
    });
  });
});
