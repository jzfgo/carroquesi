import argparse
import plistlib
import uuid
from pathlib import Path

PROD_BASE_URL = "https://carroquesi-backend-382391287685.europe-west1.run.app"
OBJECT_REPLACEMENT_CHAR = "￼"


def _magic_variable(output_uuid: str, output_name: str) -> dict:
    return {
        "Value": {
            "string": OBJECT_REPLACEMENT_CHAR,
            "attachmentsByRange": {
                "{0, 1}": {
                    "Type": "ActionOutput",
                    "OutputUUID": output_uuid,
                    "OutputName": output_name,
                }
            },
        },
        "WFSerializationType": "WFTextTokenString",
    }


def _plain(text: str) -> dict:
    return {
        "Value": {"string": text, "attachmentsByRange": {}},
        "WFSerializationType": "WFTextTokenString",
    }


def build_workflow(base_url: str) -> dict:
    key_uuid = str(uuid.uuid4()).upper()
    ask_uuid = str(uuid.uuid4()).upper()

    key_action = {
        "WFWorkflowActionIdentifier": "is.workflow.actions.gettext",
        "WFWorkflowActionParameters": {"UUID": key_uuid, "WFTextActionText": ""},
    }
    ask_action = {
        "WFWorkflowActionIdentifier": "is.workflow.actions.ask",
        "WFWorkflowActionParameters": {
            "UUID": ask_uuid,
            "WFInputType": "Text",
            "WFAskActionPrompt": "¿Qué quieres añadir a la lista?",
        },
    }
    post_action = {
        "WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl",
        "WFWorkflowActionParameters": {
            "WFURL": f"{base_url}/lists/default/items",
            "WFHTTPMethod": "POST",
            "WFHTTPBodyType": "JSON",
            "WFJSONValues": {
                "Value": {
                    "WFDictionaryFieldValueItems": [
                        {
                            "WFItemType": 0,
                            "WFKey": _plain("name"),
                            "WFValue": _magic_variable(ask_uuid, "Provided Input"),
                        }
                    ]
                },
                "WFSerializationType": "WFDictionaryFieldValue",
            },
            "WFHTTPHeaders": {
                "Value": {
                    "WFDictionaryFieldValueItems": [
                        {
                            "WFItemType": 0,
                            "WFKey": _plain("X-Api-Key"),
                            "WFValue": _magic_variable(key_uuid, "Text"),
                        }
                    ]
                },
                "WFSerializationType": "WFDictionaryFieldValue",
            },
        },
    }
    notify_action = {
        "WFWorkflowActionIdentifier": "is.workflow.actions.notification",
        "WFWorkflowActionParameters": {"WFNotificationActionBody": "Añadido a CarroQueSí ✅"},
    }

    return {
        "WFWorkflowClientVersion": "2607.0.2.3",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 4282601983,
            "WFWorkflowIconGlyphNumber": 61440,
        },
        "WFWorkflowImportQuestions": [],
        "WFWorkflowTypes": [],
        "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFURLContentItem"],
        "WFWorkflowHasShortcutInputVariables": False,
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowActions": [key_action, ask_action, post_action, notify_action],
    }


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Build the unsigned Siri Shortcut served by GET /shortcuts/cqs.shortcut."
    )
    parser.add_argument("--base-url", default=PROD_BASE_URL, help="backend base URL")
    parser.add_argument(
        "--out",
        type=Path,
        default=Path("cqs_unsigned.shortcut"),
        help="output path for the unsigned plist",
    )
    args = parser.parse_args()

    with args.out.open("wb") as f:
        plistlib.dump(build_workflow(args.base_url), f)
    print(f"wrote {args.out} (base URL: {args.base_url})")
    print("sign it with:")
    print(
        f"  shortcuts sign --mode anyone --input {args.out} "
        "--output backend/app/static/cqs.shortcut"
    )


if __name__ == "__main__":
    main()
