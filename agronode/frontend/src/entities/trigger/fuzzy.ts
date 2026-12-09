export interface MembershipFunction {
  name: string
  sensor?: string
  type: 'triangle' | 'trapezoid' | 'left_shoulder' | 'right_shoulder' | 'gaussian' | 'bell' | 'sigmoid'
  parameters: number[]
}

export interface Condition {
  sensor: string
  membership: string
}

export interface Action {
  type: string
  value: number
  url?: string
  method?: string
  headers?: Record<string, string>
  body?: string
}

export interface Rule {
  name: string
  conditions: Condition[]
  operator?: 'AND' | 'OR'
  action: Action
}

export interface FuzzyTrigger {
  name?: string
  membershipFunctions: MembershipFunction[]
  rules: Rule[]
}

export interface RuleResult {
  name: string
  strength: number
  action: Action
  value: number
}

export interface EvaluationResult {
  input: Record<string, number>
  memberships: Record<string, Record<string, number>>
  rules: RuleResult[]
}
