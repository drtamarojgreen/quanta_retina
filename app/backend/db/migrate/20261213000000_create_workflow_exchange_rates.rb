# Exchange rates a project uses to express costs in other currencies in its own currency:
# one unit of `currency` is worth `rate` units of the project's currency. They are planning
# assumptions entered by the project's owner, not market data.
class CreateWorkflowExchangeRates < ActiveRecord::Migration[7.1]
  def change
    create_table :workflow_exchange_rates, id: :uuid do |t|
      t.references :workflow, type: :uuid, null: false, foreign_key: { on_delete: :cascade }, index: false
      t.string :currency, limit: 3, null: false
      t.decimal :rate, precision: 24, scale: 12, null: false
      t.timestamps
    end
    add_index :workflow_exchange_rates, %i[workflow_id currency], unique: true
    add_check_constraint :workflow_exchange_rates, "currency ~ '^[A-Z]{3}$'", name: "exchange_rates_currency_check"
    add_check_constraint :workflow_exchange_rates, "rate > 0", name: "exchange_rates_rate_positive"
  end
end
