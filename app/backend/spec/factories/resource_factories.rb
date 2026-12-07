FactoryBot.define do
  factory :user do
    sequence(:email) { |n| "user#{n}@example.test" }
    password { "secure-password" }
    role { "member" }
  end
  factory :node_type do
    sequence(:key) { |n| "custom_node_#{n}" }
    label { key.humanize }
    is_quanta { false }
    allows_custom_rate { true }
  end
  factory :workflow do
    association :owner, factory: :user
    sequence(:name) { |n| "Workflow #{n}" }
    currency { "USD" }
  end
  factory :workflow_node do
    association :workflow
    association :node_type
    sequence(:client_key) { |n| "node-#{n}" }
  end
  factory :standard_rate do
    association :node_type
    association :published_by, factory: :user
    sequence(:version) { |n| n }
    amount { BigDecimal("0.01") }
    unit { "per_use" }
    currency { "USD" }
    effective_at { Time.current }
  end
end
