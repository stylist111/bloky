# betafish-subscriptions.json

## Intro

The contents on the betafish-subscriptions.json file are similiar to the file produced from the rules repository:
https://gitlab.com/adblockinc/ext/rules

The file contains a dictionary of the filter list subscriptions in AdBlock (both MV2 and MV3 URLs),
except for the language and Acceptable Ads filter lists.
It's used to determine the 'adblock id' for a filter list. Language and Acceptable Ads filter lists
are identified by the 'id' of their recommendation in the SDK instead.

'url': is the unique key for each entry, and either the MV3 or the MV2 URL
'adblockId': A unique string identifier in human readable form
'id': a unique string GUID, that should match the 'id' from rulesIndex file in the rulesIndex from the @eyeo/filterlists repository (if there is matching entry)
