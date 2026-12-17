import { ruleReferenceIndex } from "./rule-references";
import type {
  ElicitationHint,
  LocationSummary,
  ToolGuidance,
  ToolResultEnvelope
} from "./types";
import {
  guidanceInstructions,
  toolNames as canonicalToolNames
} from "./ai-instructions";
import type { RuleAdvice } from "./rule-json-reference-check";

export interface FlowToolNames {
  listLocations: string;
  listDevices: string;
  inspectCapabilityContext: string;
  searchRuleReferences: string;
  getRuleReference: string;
  checkRuleJsonReferences: string;
}

export interface ToolResultParts {
  text: string;
  guidance?: ToolGuidance;
}

export function toolResult<TStructured extends Record<string, unknown>>(
  text: string,
  structuredContent: TStructured
): ToolResultEnvelope<TStructured> {
  return {
    content: [{ type: "text", text }],
    structuredContent
  };
}

export function disconnectedResultParts(
  reconnectUrl: string
): ToolResultParts {
  return {
    text:
      "SmartThings 연결이 필요합니다. 웹앱에서 PAT를 먼저 연결한 뒤 다시 요청해 주세요.",
    guidance: {
      instructions: [...guidanceInstructions.disconnected],
      next: {
        step: "reconnect",
        reason: "SmartThings connection is missing or expired."
      },
      elicitation: {
        message:
          "SmartThings 연결이 필요합니다. 웹앱에서 연결한 뒤 다시 요청해 주세요.",
        requestedSchema: {
          type: "object",
          properties: {
            reconnectUrl: {
              type: "string",
              const: reconnectUrl
            }
          },
          required: ["reconnectUrl"]
        }
      }
    }
  };
}

export function connectedStatusResultParts(
  toolNames: FlowToolNames
): ToolResultParts {
  return {
    text:
      "SmartThings 연결이 활성 상태입니다. 다음으로 위치 목록을 조회하세요.",
    guidance: {
      instructions: [...guidanceInstructions.connectedStatus],
      next: {
        step: "list_locations",
        tool: toolNames.listLocations,
        reason: "Choose the SmartThings location before listing devices."
      }
    }
  };
}

export function locationResultParts(
  locations: LocationSummary[],
  toolNames: FlowToolNames
): ToolResultParts {
  if (locations.length === 0) {
    return {
      text:
        "SmartThings 위치를 찾지 못했습니다. PAT 권한이나 계정 위치 설정을 확인해야 합니다.",
      guidance: {
        instructions: [...guidanceInstructions.noLocations],
        elicitation: {
          message:
            "SmartThings 위치를 찾지 못했습니다. PAT의 Locations 읽기 권한과 계정의 위치 설정을 확인해 주세요.",
          requestedSchema: {
            type: "object",
            properties: {
              checkedPermissions: {
                type: "boolean"
              }
            },
            required: ["checkedPermissions"]
          }
        }
      }
    };
  }

  if (locations.length === 1) {
    const [location] = locations;
    return {
      text: `${location.name} 위치를 찾았습니다. 새 룰에는 기기 목록을, 수정에는 기존 룰을 확인하세요.`,
      guidance: {
        instructions: [...guidanceInstructions.oneLocation],
        next: {
          step: "list_devices",
          tool: toolNames.listDevices,
          arguments: { locationId: location.locationId },
          reason: "Only one SmartThings location is available."
        }
      }
    };
  }

  return {
    text:
      `${locations.length}개 위치를 찾았습니다. Rule을 만들 위치를 사용자에게 먼저 선택받으세요.`,
    guidance: {
      instructions: [...guidanceInstructions.multipleLocations],
      next: {
        step: "choose_location",
        reason: "The user has multiple SmartThings locations."
      },
      elicitation: locationChoiceElicitation(locations)
    }
  };
}

export function deviceListResultParts(includeIndex: boolean): ToolResultParts {
  return {
    text:
      "대상과 동작이 분명하면 초안을 작성하고, 모호한 부분만 사용자에게 확인하세요.",
    guidance: {
      instructions: [...guidanceInstructions.deviceList, ...(includeIndex ? ruleReferenceIndex : [])],
      next: {
        step: "confirm_rule_targets",
        reason:
          "Use clear targets directly. Ask only if ambiguous."
      }
    }
  };
}

export function deviceListContinuationResultParts(
  toolNames: FlowToolNames,
  locationId: string | undefined,
  nextCursor: number
): ToolResultParts {
  return {
    text: "기기 목록의 다음 페이지가 있습니다. 중간 결과를 설명하지 말고 계속 조회하세요.",
    guidance: {
      instructions: [...guidanceInstructions.deviceListContinuation],
      next: {
        step: "list_devices",
        tool: toolNames.listDevices,
        arguments: {
          ...(locationId ? { locationId } : {}),
          cursor: nextCursor
        },
        reason:
          "The GPT Actions device list is paginated; continue automatically before responding to the user."
      }
    }
  };
}

export function capabilityContextResultParts(hasWarnings: boolean): ToolResultParts {
  if (hasWarnings) {
    return {
      text: "Capability context에 확인하지 못한 항목이 있습니다. 조회한 정보와 경고를 구분해 확인하세요.",
      guidance: { instructions: [...guidanceInstructions.capabilityContext] }
    };
  }
  return {
    text:
      "Capability context를 조회했습니다. 확인된 정보로 룰에 사용할 값을 검토하세요.",
    guidance: {
      instructions: [...guidanceInstructions.capabilityContext]
    }
  };
}

export function rulesListResultParts(): ToolResultParts {
  return {
    text: "기존 Rule 목록을 찾았습니다. 이 결과는 읽기 전용 참고 정보입니다.",
    guidance: {
      instructions: [...guidanceInstructions.rulesList]
    }
  };
}

export function ruleDetailResultParts(ruleName: string): ToolResultParts {
  return {
    text: `${ruleName} Rule 상세를 조회했습니다. 이 결과는 읽기 전용 참고 정보입니다.`,
    guidance: {
      instructions: [...guidanceInstructions.ruleDetail]
    }
  };
}

export function ruleReferenceSearchResultParts(count: number): ToolResultParts {
  if (count === 0) {
    return {
      text: "일치하는 룰 예시가 없습니다. 확인한 기기 정보와 문법으로 초안을 작성할 수 있는지 검토하세요.",
      guidance: {
        instructions: [...guidanceInstructions.referenceSearchEmpty],
        next: {
          step: "draft_rule_json",
          reason: "Use confirmed context if sufficient. There is no example to fetch."
        }
      }
    };
  }
  return {
    text:
      `룰 예시 ${count}개를 찾았습니다. 사용할 예시의 상세 내용과 작성 지침을 먼저 확인하세요.`,
    guidance: {
      instructions: [...guidanceInstructions.referenceSearch],
      next: {
        step: "get_rule_reference",
        tool: canonicalToolNames.getRuleReference,
        reason: "Read the selected reference detail and mapping notes before using the example."
      }
    }
  };
}

export function ruleReferenceDetailResultParts(): ToolResultParts {
  return {
    text:
      "Rule 예시 상세를 조회했습니다. placeholder를 확인된 ID로 바꾼 뒤 참조 점검을 호출하세요.",
    guidance: {
      instructions: [...guidanceInstructions.referenceDetail],
      next: {
        step: "draft_rule_json",
        reason: "The reference example must be mapped to the user's confirmed devices."
      }
    }
  };
}

const adviceText: Record<Exclude<RuleAdvice["code"], "MISSING_OPERAND">, string> = {
  CHANGE_DEVICE: "기기 값 변화는 changes.operand.device에 둡니다. 조건 id는 changes.id에 둡니다.",
  CHANGE_COMPARISON: "changes.operand에는 값 하나를 둡니다. 비교라면 changes.equals 또는 changes.greaterThan 아래에 left와 right를 넣으세요.",
  NUMBER_OPERAND: "숫자 피연산자에는 정수면 integer, 소수면 decimal을 사용하세요.",
  CHECK_TOGGLE_TARGET: "토글 대상의 기기와 기능을 확인하세요.",
  CHECK_DATETIME_LOCATION: "일시 조건의 장소가 룰의 장소와 다릅니다.",
  INVALID_TRIGGER: "조건의 시작 방식(trigger)이 Auto, Always, Never 중 하나인지 확인하세요.",
  MISPLACED_BRANCH: "실행 목록이 조건 밖에 있습니다.",
  EXPECTED_ACTION_ARRAY: "분기 안의 동작이 배열인지 확인하세요.",
  INVALID_LITERAL_TYPE: "값의 자료형을 확인하세요.",
  INVALID_INTERVAL_UNIT: "시간 단위의 표기를 확인하세요."
};

function reviewHints(advice: RuleAdvice[]): string[] {
  // Only known grammar keys are safe to quote. Map keys can be arbitrary
  // user data, so point to the enclosing operand in the public message.
  const lines = advice.map(item => {
    const path = item.path.replace(/\.map(?:\.|\[).*/su, ".map").slice(0, 200);
    if (item.code === "MISPLACED_BRANCH" && item.suggestedPath && item.suggestedPath.length <= 200) {
      return `확인 권고 · MISPLACED_BRANCH · ${adviceText[item.code]} (${path} → ${item.suggestedPath})`;
    }
    if (item.code === "MISSING_OPERAND") {
      const index = /\.(?:and|or)\[(\d+)\]\.[^.]+\.(?:left|right)$/u.exec(path)?.[1];
      const where = index === undefined ? "" : `${Number(index) + 1}번째 조건에서 `;
      const side = item.path.endsWith(".left") ? "왼쪽" : "오른쪽";
      return `확인 권고 · ${where}비교할 ${side} 값이 빠졌습니다. (${path})`;
    }
    return `확인 권고 · ${adviceText[item.code]} (${path})`;
  });
  return [...new Set(lines)].slice(0, 5);
}

export function referenceCheckResultParts(
  referencesOk: boolean,
  toolNames: FlowToolNames,
  advice: RuleAdvice[] = [],
  purpose: "review" | "diagnostic" = "review"
): ToolResultParts {
  const hints = reviewHints(advice);
  if (purpose === "diagnostic") {
    return {
      text: [referencesOk ? "참조 오류가 없습니다." : "참조 오류를 확인해 주세요.", ...hints].join("\n"),
      guidance: { instructions: [...hints, ...(referencesOk ? [] : guidanceInstructions.referenceCheckFailed)] }
    };
  }
  if (referencesOk) {
    return {
      text: [...hints, "장소·기기·컴포넌트·기능 참조 검사 통과. 저장·실행은 확인하지 않았습니다."].join("\n"),
      guidance: {
        instructions: hints,
        next: {
          step: "show_checked_draft",
          reason: hints.length
            ? "Reference check passed with separate hints for review before display."
            : "Reference check passed for this draft only."
        }
      }
    };
  }

  return {
    text: ["Rule JSON에서 확인하지 못한 참조가 있습니다. 오류 위치와 사유를 확인하세요.", ...hints].join("\n"),
    guidance: {
      instructions: [...guidanceInstructions.referenceCheckFailed, ...hints],
      next: {
        step: "draft_rule_json",
        tool: toolNames.checkRuleJsonReferences,
        reason: "Verify the affected references and inventory before rechecking the full draft."
      }
    }
  };
}

export function createRuleExecutionResultParts(
  executionStatus: string
): ToolResultParts {
  if (executionStatus === "created") {
    return {
      text: "Rule을 생성했고 같은 PAT로 재조회했습니다."
    };
  }

  if (executionStatus === "create_not_confirmed") {
    return {
      text: "Rule 생성 결과가 미확정입니다. 재전송하지 말고 현재 목록과 해당 룰의 내용을 확인하세요."
    };
  }

  if (executionStatus === "duplicate_name") {
    return {
      text: "같은 이름의 Rule이 이미 있어 생성하지 않았습니다."
    };
  }

  return {
    text:
      "SmartThings가 Rule 생성을 거부했습니다. 요청과 원문 응답을 확인하세요."
  };
}

export function updateRuleExecutionResultParts(
  executionStatus: string
): ToolResultParts {
  if (executionStatus === "updated") {
    return {
      text: "Rule을 수정했고 같은 PAT로 재조회했습니다."
    };
  }

  if (executionStatus === "update_not_confirmed") {
    return {
      text: "Rule 수정 결과가 미확정입니다. 재전송하지 말고 해당 룰의 현재 내용을 확인하세요."
    };
  }

  return {
    text:
      "SmartThings가 Rule 수정을 거부했습니다. 요청과 원문 응답을 확인하세요."
  };
}

export function deleteRuleExecutionResultParts(
  executionStatus: string
): ToolResultParts {
  if (executionStatus === "deleted") {
    return {
      text: "Rule을 삭제했고 같은 PAT 상세 재조회에서 대상이 없음을 확인했습니다."
    };
  }

  if (executionStatus === "delete_not_confirmed") {
    return {
      text:
        "Rule 삭제 요청 후 같은 PAT 상세 재조회로 삭제를 확인하지 못했습니다. 성공이라고 단정하지 마세요."
    };
  }

  return {
    text:
      "SmartThings가 Rule 삭제 요청을 거부했습니다. 응답 내용과 같은 PAT 재조회 결과를 확인하세요."
  };
}

export function setRuleStatusExecutionResultParts(
  executionStatus: string
): ToolResultParts {
  if (executionStatus === "enabled") {
    return {
      text: "Rule을 활성화했고 같은 PAT로 재조회해 활성 상태를 확인했습니다."
    };
  }

  if (executionStatus === "disabled") {
    return {
      text: "Rule을 비활성화했고 같은 PAT로 재조회해 비활성 상태를 확인했습니다."
    };
  }

  if (executionStatus === "already_enabled") {
    return {
      text:
        "이 Rule은 이미 활성 상태라 SmartThings 상태 변경 요청을 보내지 않았습니다."
    };
  }

  if (executionStatus === "already_disabled") {
    return {
      text:
        "이 Rule은 이미 비활성 상태라 SmartThings 상태 변경 요청을 보내지 않았습니다."
    };
  }

  if (executionStatus === "status_not_confirmed") {
    return {
      text:
        "상태 변경 요청은 성공했지만 same-PAT readback으로 목표 상태를 확인하지 못했습니다. 성공이라고 단정하지 마세요."
    };
  }

  return {
    text:
      "SmartThings가 Rule 상태 변경 요청을 거부했습니다. 원문 응답과 재조회 결과를 확인하세요."
  };
}

function locationChoiceElicitation(locations: LocationSummary[]): ElicitationHint {
  return {
    message: "어느 SmartThings 위치에서 Rule을 만들까요?",
    requestedSchema: {
      type: "object",
      properties: {
        locationId: {
          type: "string",
          enum: locations.map((location) => location.locationId),
          enumNames: locations.map((location) => location.name)
        }
      },
      required: ["locationId"]
    }
  };
}
