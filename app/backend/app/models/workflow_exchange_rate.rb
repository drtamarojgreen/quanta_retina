# One unit of `currency` is worth `rate` units of the project's own currency.
class WorkflowExchangeRate < ApplicationRecord
  belongs_to :workflow

  attr_accessor :uniqueness_checked # see WorkflowNode#uniqueness_checked

  validates :currency, currency: true
  validates :currency, uniqueness: { scope: :workflow_id }, unless: :uniqueness_checked
  # Bounds mirror the numeric(24,12) column.
  validates :rate, numericality: { greater_than: 0, less_than: 1e12 }
  validate :not_the_project_currency

  private

  def not_the_project_currency
    errors.add(:currency, :same_as_project_currency) if workflow && currency == workflow.currency
  end
end
