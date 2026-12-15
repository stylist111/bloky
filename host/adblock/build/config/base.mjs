/*
 * This file is part of AdBlock  <https://getadblock.com/>,
 * Copyright (C) 2013-present  Adblock, Inc.
 *
 * AdBlock is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * AdBlock is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with AdBlock.  If not, see <http://www.gnu.org/licenses/>.
 */

export default {
  basename: "adblock",
  version: "6.58.0",
  webpack: {
    bundles: [
      {
        dest: "polyfill.js",
        src: ["adblockplusui/adblockpluschrome/lib/polyfill.js"],
      },
      {
        dest: "abp-background.js",
        src: [
          "adblock-betafish/extension/bootstrap/serviceworkerInit.js",
          "src/bootstrap/background/bootstrap.entry.ts",
          "adblockplusui/adblockpluschrome/lib/devtools.js",
          "adblock-betafish/alias/subscriptionInit.js",
          "adblockplusui/adblockpluschrome/lib/messageResponder.js",
          "adblockplusui/adblockpluschrome/lib/filterConfiguration.js",
          "../../node_modules/jquery/dist/jquery.min.js",
          "adblock-betafish/errorreporting.js",
          "adblock-betafish/alias/parseFilter.js",
          "adblock-betafish/background.js",
          "adblock-betafish/allowlisting.js",
          "adblock-betafish/contextmenus.js",
          "adblock-betafish/alias/icon.js",
          "adblock-betafish/picreplacement/bypass-mode-bg.js",
          "adblock-betafish/picreplacement/distraction-control-bg.js",
          "adblock-betafish/notifications/background/notifications.js",
          "adblock-betafish/messaging/premium-message-responder.js",
          "adblock-betafish/messaging/message-responder.js",
          "adblock-betafish/api/protected/background/getadblock.js",
          "adblock-betafish/onpage-dialog/background/index.ts",
          "adblock-betafish/new-tab/background/index.ts",
        ],
      },
      {
        dest: "globals-front.js",
        src: ["src/globals/front/index.ts"],
      },
      {
        dest: "onpage-dialog.postload.js",
        src: ["adblock-betafish/onpage-dialog/content/dialog.ts"],
      },
      {
        dest: "options.js",
        src: ["src/options/ui/bootstrap.entry.ts"],
      },
      {
        dest: "popup.js",
        src: ["src/popup/ui/bootstrap.entry.ts"],
      },
      {
        dest: "info-injector.preload.js",
        src: ["src/info-injector/content/index.ts"],
      },
      {
        dest: "adblock-push-notification-cs.js",
        src: ["src/premium-push-notification/content/push-notification-cs.ts"],
      },
      {
        dest: "adblock-deny-push-notifications-requests.js",
        src: ["src/premium-push-notification/content/deny-notifications-requests.ts"],
      },
      {
        dest: "yt-auto-allowlist.preload.js",
        package: "@eyeo-fragments/yt-wall-detection",
        src: "/content",
      },
      {
        dest: "reverse-trial.preload.js",
        package: "@eyeo-fragments/reverse-trial",
        src: "/content",
      },
      {
        dest: "public-api.preload.js",
        package: "@eyeo-fragments/public-api",
        src: "/content",
      },
      {
        dest: "conflict-detection.preload.js",
        package: "@eyeo-fragments/conflict-detection",
        src: "/content",
      },
      {
        dest: "cookie-banner-detection.preload.js",
        package: "@eyeo-fragments/cookie-banner-detection",
        src: ["/content"],
      },
      {
        dest: "close-tab.preload.js",
        package: "@eyeo-fragments/close-tab",
        src: ["/content"],
      },
    ],
  },
  mapping: {
    copy: [
      {
        dest: "button",
        src: [
          "adblock-betafish/button/**/*.html",
          "adblock-betafish/button/**/*.js",
          "adblock-betafish/button/**/*.css",
          "adblock-betafish/button/**/*.json",
        ],
        ignore: [
          "adblock-betafish/button/filtering-options.html",
          "adblock-betafish/button/ai-summaries-confirm.html",
          "adblock-betafish/button/cookie-confirm.html",
          "adblock-betafish/button/distractions-confirm.html",
          "adblock-betafish/button/undo-allow-confirm.html",
        ],
      },
      {
        dest: "icons",
        src: ["icons/*.png", "icons/*.gif", "icons/*.svg", "icons/*.woff2"],
      },
      {
        dest: "icons/dark_theme/",
        src: "icons/themes/dark/*.svg",
      },
      {
        dest: "icons/default_theme/",
        src: "icons/themes/default/*.svg",
      },
      {
        dest: "icons/solarized_theme/",
        src: "icons/themes/solarized/*.svg",
      },
      {
        dest: "icons/solarized_light_theme/",
        src: "icons/themes/solarized_light/*.svg",
      },
      {
        dest: "icons/ocean_theme/",
        src: "icons/themes/ocean/*.svg",
      },
      {
        dest: "icons/rebecca_purple_theme/",
        src: "icons/themes/rebecca_purple/*.svg",
      },
      {
        dest: "icons/sunshine_theme/",
        src: "icons/themes/sunshine/*.svg",
      },
      {
        dest: "icons/watermelon_theme/",
        src: "icons/themes/watermelon/*.svg",
      },
      {
        dest: "fonts/",
        src: "adblock-betafish/fonts/font-face.css",
      },
      {
        dest: "ext/",
        src: ["adblockplusui/adblockpluschrome/ext/**"],
      },
      {
        dest: "skin/",
        src: ["adblockplusui/skin/devtools-panel.css"],
      },
      {
        dest: "data/",
        src: ["adblock-betafish/data/locales.json"],
      },
      {
        dest: "",
        src: [
          "RELEASE_NOTES.md",
          "COPYING",
          "LICENSE-THIRD-PARTY",
          "adblock-betafish/translators.json",
          "adblock-betafish/adblock.css",
          "adblock-betafish/picreplacement/contentscript-loader.js",
          "adblock-betafish/picreplacement/premium.preload.js",
          "adblockplusui/adblockpluschrome/devtools.html",
          "adblockplusui/adblockpluschrome/devtools.js",
          "adblockplusui/devtools-panel.html",
          "adblockplusui/devtools-panel.js",
          "adblock-betafish/alias/i18n.js",
          "adblockplusui/proxy.html",
        ],
      },
    ],
    rename: [
      {
        dest: "data/rules/index.json",
        package: "@eyeo/rules-utils",
        src: "dist/adblock/index/adblock.json",
      },
      {
        dest: "icons/MaterialIcons-Regular.woff2",
        package: "@eyeo/material-icons",
        src: "src/MaterialIcons-Regular.woff2",
      },
      {
        dest: "jquery-3.5.1.min.js",
        package: "jquery",
        src: "dist/jquery.min.js",
      },
      {
        dest: "Chart.min.js",
        package: "chart.js",
        src: "dist/Chart.min.js",
      },
      {
        dest: "croppie.js",
        package: "@eyeo/croppie",
        src: "src/croppie.js",
      },
      {
        dest: "croppie.css",
        package: "@eyeo/croppie",
        src: "src/croppie.css",
      },
      {
        dest: "fonts/lato-regular.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-400-normal.woff",
      },
      {
        dest: "fonts/lato-ext-regular.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-ext-400-normal.woff",
      },
      {
        dest: "fonts/lato-italic.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-400-italic.woff",
      },
      {
        dest: "fonts/lato-ext-italic.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-ext-400-italic.woff",
      },
      {
        dest: "fonts/lato-bold.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-700-normal.woff",
      },
      {
        dest: "fonts/lato-ext-bold.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-ext-700-normal.woff",
      },
      {
        dest: "fonts/lato-bolditalic.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-700-italic.woff",
      },
      {
        dest: "fonts/lato-ext-bolditalic.woff",
        package: "@fontsource/lato",
        src: "files/lato-latin-ext-700-italic.woff",
      },
      {
        dest: "adblock-errorreporting.js",
        src: "adblock-betafish/errorreporting.js",
      },
      {
        dest: "adblock-functions.js",
        src: "adblock-betafish/functions.js",
      },
      {
        dest: "adblock-getadblock.js",
        src: "adblock-betafish/api/protected/content/getadblock.js",
      },
      {
        dest: "adblock-options-events.js",
        src: "adblock-betafish/options/events.js",
      },
      {
        dest: "adblock-options-settingsproxy.js",
        src: "adblock-betafish/messaging/settingsproxy.js",
      },
      {
        dest: "adblock-onpage-dialog-user.css",
        src: "adblock-betafish/onpage-dialog/content/dialog-user.css",
      },
      {
        dest: "adblock-options-prefsproxy.js",
        src: "adblock-betafish/messaging/prefsproxy.js",
      },
      {
        dest: "adblock-options-filtersproxy.js",
        src: "adblock-betafish/messaging/filtersproxy.js",
      },
      {
        dest: "adblock-options-subscriptionsproxy.js",
        src: "adblock-betafish/messaging/subscriptionsproxy.js",
      },
      {
        dest: "adblock-options-subscriptionadapterproxy.js",
        src: "adblock-betafish/messaging/subscriptionadapterproxy.js",
      },
      {
        dest: "adblock-options-localdatacollectionproxy.js",
        src: "adblock-betafish/messaging/localdatacollectionproxy.js",
      },
      {
        dest: "adblock-options-datacollectionproxy.js",
        src: "adblock-betafish/messaging/datacollectionproxy.js",
      },
      {
        dest: "adblock-options-listenersupport.js",
        src: "adblock-betafish/messaging/listenersupport.js",
      },
      {
        dest: "adblock-options-premiumproxy.js",
        src: "adblock-betafish/messaging/premiumproxy.js",
      },
      {
        dest: "adblock-options-tabs.css",
        src: "adblock-betafish/options/tabs.css",
      },
      {
        dest: "adblock-options-tabs.js",
        src: "adblock-betafish/options/tabs.js",
      },
      {
        dest: "options.html",
        src: "adblock-betafish/options/index.html",
      },
      {
        dest: "adblock-options-index.js",
        src: "adblock-betafish/options/index.js",
      },
      {
        dest: "adblock-options-options.css",
        src: "adblock-betafish/options/options.css",
      },
      {
        dest: "adblock-options-general.js",
        src: "adblock-betafish/options/general.js",
      },
      {
        dest: "adblock-options-general.html",
        src: "adblock-betafish/options/general.html",
      },
      {
        dest: "adblock-options-premium-filters.js",
        src: "adblock-betafish/options/premium-filters.js",
      },
      {
        dest: "adblock-options-premium-filters.html",
        src: "adblock-betafish/options/premium-filters.html",
      },
      {
        dest: "adblock-options-filters.js",
        src: "adblock-betafish/options/filters.js",
      },
      {
        dest: "adblock-options-filters.html",
        src: "adblock-betafish/options/filters.html",
      },
      {
        dest: "adblock-options-customize.js",
        src: "adblock-betafish/options/customize.js",
      },
      {
        dest: "adblock-options-customize.html",
        src: "adblock-betafish/options/customize.html",
      },
      {
        dest: "adblock-options-support.js",
        src: "adblock-betafish/options/support.js",
      },
      {
        dest: "adblock-options-support.html",
        src: "adblock-betafish/options/support.html",
      },
      {
        dest: "adblock-options-themes.js",
        src: "adblock-betafish/options/themes.js",
      },
      {
        dest: "adblock-options-stats-tabs.html",
        src: "adblock-betafish/options/stats-tabs.html",
      },
      {
        dest: "adblock-options-stats-tabs.js",
        src: "adblock-betafish/options/stats-tabs.js",
      },
      {
        dest: "adblock-options-stats-tabs.css",
        src: "adblock-betafish/options/stats-tabs.css",
      },
      {
        dest: "adblock-button-popup.html",
        src: "adblock-betafish/button/popup.html",
      },
      {
        dest: "adblock-button-filtering-options.html",
        src: "adblock-betafish/button/filtering-options.html",
      },
      {
        dest: "adblock-button-ai-summaries-confirm.html",
        src: "adblock-betafish/button/ai-summaries-confirm.html",
      },
      {
        dest: "adblock-button-cookie-confirm.html",
        src: "adblock-betafish/button/cookie-confirm.html",
      },
      {
        dest: "adblock-button-distractions-confirm.html",
        src: "adblock-betafish/button/distractions-confirm.html",
      },
      {
        dest: "adblock-button-undo-allow-confirm.html",
        src: "adblock-betafish/button/undo-allow-confirm.html",
      },
      {
        dest: "adblock-uiscripts-adblock-wizard.css",
        src: "adblock-betafish/uiscripts/adblock-wizard.css",
      },
      {
        dest: "adblock-uiscripts-load_wizard_resources.js",
        src: "adblock-betafish/uiscripts/load_wizard_resources.js",
      },
      {
        dest: "adblock-uiscripts-top_open_blacklist_ui.js",
        src: "adblock-betafish/uiscripts/top_open_blacklist_ui.js",
      },
      {
        dest: "adblock-uiscripts-top_open_whitelist_ui.js",
        src: "adblock-betafish/uiscripts/top_open_whitelist_ui.js",
      },
      {
        dest: "adblock-uiscripts-top_open_whitelist_completion_ui.js",
        src: "adblock-betafish/uiscripts/top_open_whitelist_completion_ui.js",
      },
      {
        dest: "adblock-uiscripts-send_content_to_back.js",
        src: "adblock-betafish/uiscripts/send_content_to_back.js",
      },
      {
        dest: "adblock-uiscripts-blacklisting-overlay.js",
        src: "adblock-betafish/uiscripts/blacklisting/overlay.js",
      },
      {
        dest: "adblock-uiscripts-rightclick_hook.js",
        src: "adblock-betafish/uiscripts/blacklisting/rightclick_hook.js",
      },
      {
        dest: "adblock-uiscripts-blacklisting-clickwatcher.js",
        src: "adblock-betafish/uiscripts/blacklisting/clickwatcher.js",
      },
      {
        dest: "adblock-uiscripts-blacklisting-elementchain.js",
        src: "adblock-betafish/uiscripts/blacklisting/elementchain.js",
      },
      {
        dest: "adblock-uiscripts-blacklisting-blacklistui.js",
        src: "adblock-betafish/uiscripts/blacklisting/blacklistui.js",
      },
      {
        dest: "adblock-picreplacement.js",
        src: "adblock-betafish/picreplacement/picreplacement.js",
      },
      {
        dest: "adblock-picreplacement-image-sizes-map.js",
        src: "adblock-betafish/picreplacement/image-sizes-map.js",
      },
      {
        dest: "adblock-options-mab.html",
        src: "adblock-betafish/options/mab.html",
      },
      {
        dest: "adblock-options-mab.css",
        src: "adblock-betafish/options/mab.css",
      },
      {
        dest: "adblock-options-mab.js",
        src: "adblock-betafish/options/mab.js",
      },
      {
        dest: "adblock-options-mab-image-swap.html",
        src: "adblock-betafish/options/image-swap.html",
      },
      {
        dest: "adblock-options-mab-image-swap.js",
        src: "adblock-betafish/options/image-swap.js",
      },
      {
        dest: "adblock-options-mab-themes.html",
        src: "adblock-betafish/options/themes-mab.html",
      },
      {
        dest: "adblock-options-mab-themes.js",
        src: "adblock-betafish/options/themes.js",
      },
      {
        dest: "adblock-options-premium-payment.js",
        src: "adblock-betafish/options/premium-payment.js",
      },
      {
        dest: "adblock-color-themes.css",
        src: "adblock-betafish/options/color_themes.css",
      },
      {
        dest: "adblock-picreplacement-imageview.html",
        src: "adblock-betafish/picreplacement/options/imageview.html",
      },
      {
        dest: "adblock-picreplacement-imageview.js",
        src: "adblock-betafish/picreplacement/options/imageview.js",
      },
      {
        dest: "adblock-picreplacement-options-imageview.css",
        src: "adblock-betafish/picreplacement/options/imageview.css",
      },
      {
        dest: "icons/adblock-picreplacement-images-cat.png",
        src: "adblock-betafish/picreplacement/images/cat.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-cat-grayscale.png",
        src: "adblock-betafish/picreplacement/images/cat_grayscale.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-dog.png",
        src: "adblock-betafish/picreplacement/images/dog.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-dog-grayscale.png",
        src: "adblock-betafish/picreplacement/images/dog_grayscale.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-landscape.png",
        src: "adblock-betafish/picreplacement/images/landscape.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-landscape-grayscale.png",
        src: "adblock-betafish/picreplacement/images/landscape_grayscale.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-goat.png",
        src: "adblock-betafish/picreplacement/images/goat.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-goat-grayscale.png",
        src: "adblock-betafish/picreplacement/images/goat_grayscale.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-ocean.png",
        src: "adblock-betafish/picreplacement/images/ocean.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-ocean-grayscale.png",
        src: "adblock-betafish/picreplacement/images/ocean_grayscale.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-food.png",
        src: "adblock-betafish/picreplacement/images/food.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-food-grayscale.png",
        src: "adblock-betafish/picreplacement/images/food_grayscale.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-bird.png",
        src: "adblock-betafish/picreplacement/images/bird.png",
      },
      {
        dest: "icons/adblock-picreplacement-images-bird-grayscale.png",
        src: "adblock-betafish/picreplacement/images/bird_grayscale.png",
      },
      {
        dest: "managed-storage-schema.json",
        src: "adblock-betafish/alias/managed-storage-schema.json",
      },
      {
        dest: "vendor/@eyeo/webext-ad-filtering-solution/content.js",
        package: "@eyeo/webext-ad-filtering-solution",
        src: "dist/ewe-content.js",
        replacements: [
          {
            // IMPORTANT!
            // The host prefix is used by the webext-ad-filtering-solution to
            // namespace its storage and events. It needs to be replaced with a
            // host-specific value during the build process.
            // This EXACT string must match the value in:
            // core/sdk/src/content/shared/constants.js (HOST_PREFIX_TO_REPLACE)
            search: "__host_prefix_rb9yitg346zu__",
            replace: "ab",
          },
        ],
      },
      {
        dest: "vendor/@eyeo/webext-ad-filtering-solution/content-main.js",
        package: "@eyeo/webext-ad-filtering-solution",
        src: "dist/ewe-content-main.js",
        replacements: [
          {
            // IMPORTANT!
            // The host prefix is used by the webext-ad-filtering-solution to
            // namespace its storage and events. It needs to be replaced with a
            // host-specific value during the build process.
            // This EXACT string must match the value in:
            // core/sdk/src/content/shared/constants.js (HOST_PREFIX_TO_REPLACE)
            search: "__host_prefix_rb9yitg346zu__",
            replace: "ab",
          },
        ],
      },
      {
        dest: "vendor/@eyeo/webext-ad-filtering-solution/heavy-dependencies.js",
        package: "@eyeo/webext-ad-filtering-solution",
        src: "dist/ewe-heavy-dependencies.js",
      },
    ],
  },
  translations: {
    dest: "_locales",
    src: ["_locales/**/*.json", "../../node_modules/@eyeo-fragments/*/locales/**/*.json"],
  },
};
