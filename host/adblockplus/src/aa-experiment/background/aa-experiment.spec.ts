/*
 * This file is part of Adblock Plus <https://adblockplus.org/>,
 * Copyright (C) 2006-present eyeo GmbH
 *
 * Adblock Plus is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * Adblock Plus is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Adblock Plus.  If not, see <http://www.gnu.org/licenses/>.
 */

const mockAaUrl = "https://example.com/exceptionrules.txt";
const mockAaPrivacyUrl =
  "https://example.com/exceptionrules-privacy-friendly.txt";
const mockEasyListUrl = "https://example.com/easylist.txt";

type Listener = (...args: unknown[]) => unknown;

function createEventDispatcher(): {
  addListener: (listener: Listener) => void;
  emit: (...args: unknown[]) => void;
} {
  const listeners: Listener[] = [];
  return {
    addListener(listener) {
      listeners.push(listener);
    },
    emit(...args) {
      for (const listener of listeners) {
        listener(...args);
      }
    }
  };
}

let mockFlags: Record<string, unknown>;
let mockSubscriptionUrls: string[];
let mockPrefs: Map<string, unknown>;
let mockAddedUrls: string[];
let mockRemovedUrls: string[];
let mockExperimentsOnChanged: ReturnType<typeof createEventDispatcher>;
let mockSubscriptionsOnAdded: ReturnType<typeof createEventDispatcher>;
let mockErrors: unknown[];
let mockAddFailures: number;
let mockBeforeAddedEvent: (() => void) | null;

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function startModule(): Promise<void> {
  const { start } = await import("./aa-experiment");
  await start();
}

async function setInArm(inArm: boolean): Promise<void> {
  mockFlags = inArm ? { "bt-atf-exp-no-aa": true } : {};
  mockExperimentsOnChanged.emit();
  await flush();
}

async function userAddsSubscription(url: string): Promise<void> {
  mockSubscriptionUrls.push(url);
  mockSubscriptionsOnAdded.emit({ url, enabled: true });
  await flush();
}

describe("Acceptable Ads experiment", () => {
  beforeEach(() => {
    jest.resetModules();

    mockFlags = {};
    mockSubscriptionUrls = [mockEasyListUrl, mockAaUrl];
    mockPrefs = new Map<string, unknown>([
      ["aa_experiment_removed_url", ""],
      ["aa_experiment_user_restored", false],
      ["additional_subscriptions", []]
    ]);
    mockAddedUrls = [];
    mockRemovedUrls = [];
    mockExperimentsOnChanged = createEventDispatcher();
    mockSubscriptionsOnAdded = createEventDispatcher();
    mockErrors = [];
    mockAddFailures = 0;
    mockBeforeAddedEvent = null;

    jest.mock("@eyeo/webext-ad-filtering-solution", () => {
      return {
        experiments: {
          getFlag: async (flag: string) => mockFlags[flag],
          onChanged: mockExperimentsOnChanged
        },
        subscriptions: {
          ACCEPTABLE_ADS_URL: mockAaUrl,
          ACCEPTABLE_ADS_PRIVACY_URL: mockAaPrivacyUrl,
          getSubscriptions: async () =>
            mockSubscriptionUrls.map((url) => ({ url, enabled: true })),
          add: async (url: string) => {
            if (mockAddFailures > 0) {
              mockAddFailures--;
              throw new Error("Failed to add subscription");
            }
            mockAddedUrls.push(url);
            mockSubscriptionUrls.push(url);
            mockBeforeAddedEvent?.();
            mockSubscriptionsOnAdded.emit({ url, enabled: true });
          },
          remove: async (url: string) => {
            mockRemovedUrls.push(url);
            mockSubscriptionUrls = mockSubscriptionUrls.filter(
              (it) => it !== url
            );
          },
          onAdded: mockSubscriptionsOnAdded
        }
      };
    });
    jest.mock("../../../adblockpluschrome/lib/prefs", () => {
      return {
        Prefs: {
          get: (key: string) => mockPrefs.get(key),
          set: async (key: string, value: unknown) => {
            mockPrefs.set(key, value);
          },
          untilLoaded: Promise.resolve()
        }
      };
    });
    jest.mock("~/logger/background", () => {
      return {
        reportAndLogError: (error: unknown) => {
          mockErrors.push(error);
        }
      };
    });
  });

  afterEach(() => {
    expect(mockErrors).toEqual([]);
  });

  it("does nothing for users outside of the experiment arm", async () => {
    await startModule();

    expect(mockSubscriptionUrls).toEqual([mockEasyListUrl, mockAaUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe("");
  });

  it("turns off Acceptable Ads when the user enters the arm", async () => {
    await startModule();
    await setInArm(true);

    expect(mockRemovedUrls).toEqual([mockAaUrl]);
    expect(mockSubscriptionUrls).toEqual([mockEasyListUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
  });

  it("turns off Acceptable Ads on startup for users in the arm", async () => {
    mockFlags = { "bt-atf-exp-no-aa": true };
    await startModule();

    expect(mockRemovedUrls).toEqual([mockAaUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
  });

  it("turns off the privacy friendly Acceptable Ads variant", async () => {
    mockSubscriptionUrls = [mockEasyListUrl, mockAaPrivacyUrl];
    await startModule();
    await setInArm(true);

    expect(mockRemovedUrls).toEqual([mockAaPrivacyUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaPrivacyUrl);
  });

  it("leaves users alone who had Acceptable Ads off already", async () => {
    mockSubscriptionUrls = [mockEasyListUrl];
    await startModule();
    await setInArm(true);
    await setInArm(false);

    expect(mockRemovedUrls).toEqual([]);
    expect(mockAddedUrls).toEqual([]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe("");
  });

  it("turns the same Acceptable Ads variant back on when the user leaves the arm", async () => {
    mockSubscriptionUrls = [mockEasyListUrl, mockAaPrivacyUrl];
    await startModule();
    await setInArm(true);
    await setInArm(false);

    expect(mockAddedUrls).toEqual([mockAaPrivacyUrl]);
    expect(mockSubscriptionUrls).toEqual([mockEasyListUrl, mockAaPrivacyUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe("");
    expect(mockPrefs.get("aa_experiment_user_restored")).toBe(false);
  });

  it("doesn't turn off Acceptable Ads again after a restart", async () => {
    mockFlags = { "bt-atf-exp-no-aa": true };
    await startModule();

    jest.resetModules();
    await startModule();

    expect(mockRemovedUrls).toEqual([mockAaUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
  });

  it("respects the user turning Acceptable Ads back on during the experiment", async () => {
    await startModule();
    await setInArm(true);
    await userAddsSubscription(mockAaUrl);

    expect(mockPrefs.get("aa_experiment_removed_url")).toBe("");
    expect(mockPrefs.get("aa_experiment_user_restored")).toBe(true);

    await setInArm(true);

    expect(mockRemovedUrls).toEqual([mockAaUrl]);
    expect(mockSubscriptionUrls).toContain(mockAaUrl);
  });

  it("doesn't add Acceptable Ads twice when the user turned it back on", async () => {
    await startModule();
    await setInArm(true);
    await userAddsSubscription(mockAaUrl);
    await setInArm(false);

    expect(mockAddedUrls).toEqual([]);
    expect(mockPrefs.get("aa_experiment_user_restored")).toBe(true);
  });

  it("ignores other subscriptions being added", async () => {
    await startModule();
    await setInArm(true);
    await userAddsSubscription("https://example.com/other.txt");

    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
    expect(mockPrefs.get("aa_experiment_user_restored")).toBe(false);
  });

  it("can turn off Acceptable Ads again when the user re-enters the arm later", async () => {
    await startModule();
    await setInArm(true);
    await setInArm(false);
    await setInArm(true);

    expect(mockRemovedUrls).toEqual([mockAaUrl, mockAaUrl]);
    expect(mockAddedUrls).toEqual([mockAaUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
  });
  it("keeps respecting the user's choice when the flag briefly goes away", async () => {
    await startModule();
    await setInArm(true);
    await userAddsSubscription(mockAaUrl);
    await setInArm(false);
    await setInArm(true);

    expect(mockRemovedUrls).toEqual([mockAaUrl]);
    expect(mockSubscriptionUrls).toContain(mockAaUrl);
  });

  it("retries turning Acceptable Ads back on when adding it failed", async () => {
    await startModule();
    await setInArm(true);

    mockAddFailures = 1;
    await setInArm(false);

    expect(mockErrors).toHaveLength(1);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
    mockErrors = [];

    await setInArm(false);

    expect(mockAddedUrls).toEqual([mockAaUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe("");
  });

  it("doesn't mistake its own re-add for the user's when the flag comes back right away", async () => {
    await startModule();
    await setInArm(true);

    mockBeforeAddedEvent = () => {
      mockBeforeAddedEvent = null;
      mockFlags = { "bt-atf-exp-no-aa": true };
      mockExperimentsOnChanged.emit();
    };
    await setInArm(false);

    expect(mockSubscriptionUrls).not.toContain(mockAaUrl);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
    expect(mockPrefs.get("aa_experiment_user_restored")).toBe(false);
  });

  it("doesn't turn off Acceptable Ads when an administrator added it", async () => {
    mockPrefs.set("additional_subscriptions", [mockAaUrl]);
    await startModule();
    await setInArm(true);

    expect(mockRemovedUrls).toEqual([]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe("");
  });

  it("turns off both Acceptable Ads variants when both are enabled", async () => {
    mockSubscriptionUrls = [mockEasyListUrl, mockAaUrl, mockAaPrivacyUrl];
    await startModule();
    await setInArm(true);

    expect(mockRemovedUrls).toEqual([mockAaUrl, mockAaPrivacyUrl]);
    expect(mockSubscriptionUrls).toEqual([mockEasyListUrl]);
    expect(mockPrefs.get("aa_experiment_removed_url")).toBe(mockAaUrl);
  });
});
