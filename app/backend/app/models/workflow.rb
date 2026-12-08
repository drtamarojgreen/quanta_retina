class Workflow < ApplicationRecord
  belongs_to :owner, class_name: "User"
  has_many :workflow_nodes, dependent: :destroy
  has_many :workflow_connections, dependent: :destroy
  has_many :resource_usages
  has_many :exchange_rates, -> { order(:currency) }, class_name: "WorkflowExchangeRate", inverse_of: :workflow, dependent: :delete_all
  belongs_to :team, optional: true
  has_many :activities, class_name: "WorkflowActivity", dependent: :delete_all

  # Projects a person can open: their own, and their teams'.
  scope :accessible_to, ->(user) { where(owner_id: user.id).or(where(team_id: TeamMembership.where(user_id: user.id).select(:team_id))) }

  validates :name, presence: true
  validates :currency, currency: true
  validates_planning_dates :planned_start_on, :planned_end_on
  validates_comparison_of :planned_end_on, greater_than_or_equal_to: :planned_start_on, allow_nil: true, if: :planned_start_on, message: :on_or_after_planned_start

  after_update :rebase_exchange_rates, if: :saved_change_to_currency?

  # Elements with everything pricing needs, loaded once per request and shared by the
  # estimate, the cost schedule, and the element list.
  def priced_nodes
    @priced_nodes ||= workflow_nodes.includes(:node_type, :standard_rate, :materials, :tags, :assignee).order(:created_at, :id).to_a
  end

  # The project's creator owns it outright; otherwise a person's role is their role in its team.
  def role_for(user)
    return nil unless user
    return "owner" if owner_id == user.id

    team&.role_of(user)
  end

  def editable_by?(user) = Team::EDITING_ROLES.include?(role_for(user))

  # Everyone who can open the project, with their role: the owner, then the team.
  def members
    owner_row = { user: owner, role: "owner" }
    team_rows = team ? team.memberships.includes(:user).reject { |m| m.user_id == owner_id }.sort_by { |m| m.user.email }.map { |m| { user: m.user, role: m.role } } : []
    [owner_row, *team_rows]
  end

  def tags_in_workspace = Tag.for_workspace(team_id: team_id, owner_id: owner_id)

  # Bumps the project's revision and logs the change, so teammates' designers can catch up.
  # The revision is bumped in SQL, which leaves lock_version (the project form's optimistic
  # lock) alone: an edit to an element never makes someone's open project form stale.
  def record_activity!(actor:, action:, subject_type:, subject_id: nil, subject_label: nil)
    number = self.class.connection.select_value(self.class.sanitize_sql_array(["UPDATE workflows SET revision = revision + 1 WHERE id = ? RETURNING revision", id]))
    self[:revision] = number
    clear_attribute_changes([:revision])
    activities.create!(revision: number, actor: actor, action: action, subject_type: subject_type, subject_id: subject_id,
                       subject_label: subject_label&.truncate(200), created_at: Time.current)
  end

  # The workspace's tag with this name, whatever its case, made if there is none yet.
  def find_or_create_tag!(name, color: "slate")
    clean = name.to_s.squish
    tags_in_workspace.where("lower(name) = ?", clean.downcase).first ||
      Tag.create!(name: clean, color: color, team_id: team_id, owner_id: team_id ? nil : owner_id)
  end

  # Moves the project into a team (or back to its owner's own projects). Tags follow by name
  # into the new workspace, and people who could no longer open the project are unassigned.
  def move_to_team!(new_team)
    transaction do
      self.team = new_team
      save!
      tagged = WorkflowNode.where(workflow_id: id).joins(:tags).distinct.includes(:tags)
      tagged.each do |node|
        node.tags = node.tags.map { |tag| find_or_create_tag!(tag.name, color: tag.color) }
      end
      allowed = members.map { |member| member[:user].id }
      workflow_nodes.where.not(assignee_id: nil).where.not(assignee_id: allowed).update_all(assignee_id: nil)
    end
  end


  def reload(*)
    @priced_nodes = @conversion = nil
    super
  end

  def conversion = @conversion ||= CurrencyConversion.new(self)

  # Totals per currency, plus the whole in the project's currency when every currency has a rate.
  # Summed in SQL from each element's stored estimate and its materials, so this costs the same
  # few queries whatever the project's size.
  def estimate
    base = stored_estimate
    base.merge(currency: currency,
               converted_total: conversion.total(base[:totals]),
               converted_material_total: conversion.total(base[:material_totals]),
               missing_exchange_rates: conversion.missing(base[:totals]))
  end

  def cost_schedule(granularity: "month")
    ProjectCostSchedule.call(self, granularity: granularity)
  end

  # Elements whose dates break a connection's timing, with both ends loaded to word the message.
  def conflicting_connections
    workflow_connections.where(in_conflict: true).includes(from_node: :node_type, to_node: :node_type).order(:created_at, :id)
  end

  private

  def stored_estimate
    billable = workflow_nodes.where.not(estimate_status: "NOT_BILLABLE")
    counts = billable.group(:estimate_status).count
    priced = billable.where(estimate_status: "PRICED").group(:estimated_cost_currency).sum(:estimated_cost)
    materials = WorkflowNodeMaterial.joins(:workflow_node).where(workflow_nodes: { workflow_id: id }).where.not(workflow_nodes: { estimate_status: "NOT_BILLABLE" })
                                    .group(:currency).sum(Arel.sql("ROUND(workflow_node_materials.unit_cost * workflow_node_materials.quantity, 6)"))
    { priced_node_count: counts.fetch("PRICED", 0),
      unpriced_node_count: counts.values.sum - counts.fetch("PRICED", 0),
      totals: CurrencyTotals.sum(priced.to_a + materials.to_a),
      material_totals: CurrencyTotals.sum(materials.to_a) }
  end

  # Rates are relative to the project currency, so changing it re-expresses them. If the new
  # currency had a rate r (1 new = r old), every rate is divided by r and the old currency
  # gets 1/r. Without one there is no way to relate the rates to the new currency, so they go.
  def rebase_exchange_rates
    old_currency, new_currency = saved_change_to_currency
    rates = exchange_rates.reload.to_a
    pivot = rates.find { |rate| rate.currency == new_currency }
    exchange_rates.delete_all
    return unless pivot

    rebased = rates.reject { |rate| rate.currency == new_currency }.map { |rate| [rate.currency, rate.rate / pivot.rate] }
    rebased << [old_currency, 1 / pivot.rate] if Currencies.known?(old_currency)
    rebased.each { |code, value| exchange_rates.create!(currency: code, rate: value.round(12)) }
    @conversion = nil
  end
end
