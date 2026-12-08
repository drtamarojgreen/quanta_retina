require "bigdecimal"

# Imports a whole project file (elements and connections) in one transaction. If anything in
# the file is invalid, nothing is saved and every problem found is reported, so a project is
# never left half-imported.
class WorkflowImport
  MAX_NODES = 5000 # measured in docs/scaling-assessment.md
  MAX_CONNECTIONS = 20_000
  MAX_REPORTED = 50

  class Invalid < StandardError
    attr_reader :details

    def initialize(details)
      @details = details.first(MAX_REPORTED)
      @details << I18n.t("import.more_problems", count: details.size - MAX_REPORTED) if details.size > MAX_REPORTED
      super(I18n.t("import.cancelled"))
    end
  end

  def self.call!(**args) = new(**args).call!

  def initialize(user:, workflow_id: nil, project: nil, nodes: [], connections: [])
    @user = user; @workflow_id = workflow_id; @project = (project || {}).to_h
    @nodes = nodes.map(&:to_h); @connections = connections.map(&:to_h)
    @errors = []
  end

  # Everything is checked before anything is reported, so one bad value never hides another.
  # When the project itself is invalid the rest is still validated, just not saved.
  #
  # Records are built and validated in memory (ids assigned up front so connections can refer
  # to elements), then written with one INSERT per table. Only if the database rejects that
  # does the import replay it row by row, to say which record and why.
  def call!
    check_file_shape
    raise Invalid, @errors if @nodes.empty? || @nodes.size > MAX_NODES || @connections.size > MAX_CONNECTIONS

    ActiveRecord::Base.transaction do
      workflow = target_workflow
      rates = build_exchange_rates(workflow)
      built = build_nodes(workflow)
      connections = build_connections(workflow, built)
      raise Invalid, @errors if @errors.any? || !workflow.persisted? # rolls the transaction back

      materials = built.values.flat_map { |node| @materials[node] }
      rates.each { |rate| safely_save(rate) || raise(Invalid, [I18n.t("import.problem", label: I18n.t("import.project_label"), problem: rate.errors.full_messages.to_sentence)]) }
      bulk_insert(built.values, materials, connections) || save_row_by_row(built.values, materials, connections)
      raise Invalid, @errors if @errors.any?
      workflow
    end
  end

  private

  def check_file_shape
    @errors << I18n.t("import.too_many_elements", count: @nodes.size, max: MAX_NODES) if @nodes.size > MAX_NODES
    @errors << I18n.t("import.too_many_connections", count: @connections.size, max: MAX_CONNECTIONS) if @connections.size > MAX_CONNECTIONS
    @errors << I18n.t("import.no_elements") if @nodes.empty?
    @nodes.each_with_index { |spec, i| @errors << I18n.t("import.no_id", label: node_label(spec, i)) if spec[:client_key].blank? }
    @duplicates = @nodes.map { |spec| spec[:client_key] }.compact.tally.select { |_key, count| count > 1 }.keys.to_set
    @duplicates.each { |key| @errors << I18n.t("import.duplicate_id", id: key) }
  end

  def target_workflow
    if @workflow_id
      workflow = Workflow.accessible_to(@user).find_by(id: @workflow_id) || raise(Invalid, [I18n.t("import.project_not_found")])
      raise Invalid, [I18n.t("graphql.errors.read_only_project")] unless workflow.editable_by?(@user)

      return workflow
    end

    workflow = @user.workflows.new(currency: "USD", name: @project[:name].presence || I18n.t("import.default_name"), description: @project[:description].presence)
    project_label = I18n.t("import.project_label")
    workflow.planned_start_on = parse_date(@project[:planned_start_on], project_label, :planned_start)
    workflow.planned_end_on = parse_date(@project[:planned_end_on], project_label, :planned_end)
    workflow.currency = @project[:currency].upcase if @project[:currency].present?
    @errors << I18n.t("import.project_problem", problems: workflow.errors.full_messages.to_sentence) unless workflow.save
    workflow
  end

  # A new project's exchange rates come with the file; importing into an open project keeps its own.
  def build_exchange_rates(workflow)
    return [] if @workflow_id

    Array(@project[:exchange_rates]).each_with_index.filter_map do |spec, i|
      spec = spec.to_h
      label = I18n.t("import.exchange_rate_label", index: i + 1, currency: spec[:currency])
      reported = @errors.size
      rate = WorkflowExchangeRate.new(workflow: workflow, currency: spec[:currency].to_s.upcase, rate: parse_decimal(spec[:rate], label, :exchange_rate))
      next if @errors.size > reported

      rate.uniqueness_checked = true
      next rate if rate.valid?

      @errors << I18n.t("import.problem", label: label, problem: rate.errors.full_messages.to_sentence)
      nil
    end.tap do |rates|
      repeated = rates.map(&:currency).tally.select { |_code, count| count > 1 }.keys
      repeated.each { |code| @errors << I18n.t("import.duplicate_exchange_rate", currency: code) }
    end
  end

  # { client key in the file => valid, unsaved element }, with each element's materials in @materials.
  def build_nodes(workflow)
    existing_keys = workflow.persisted? ? workflow.workflow_nodes.pluck(:client_key).to_set : Set.new
    types = NodeType.where(key: @nodes.map { |spec| spec[:type_key] }.uniq).index_by(&:key)
    standard_rates = Hash.new { |cache, type| cache[type] = type.current_standard_rate }
    @materials = {}; @labels = {}
    built = {}
    @nodes.each_with_index do |spec, i|
      label = node_label(spec, i)
      next if spec[:client_key].blank? || (@duplicates.include?(spec[:client_key]) && built.key?(spec[:client_key]))

      type = types[spec[:type_key]]
      next @errors << I18n.t("import.unknown_type", label: label, type: spec[:type_key]) unless type&.active?

      reported = @errors.size
      node = WorkflowNode.new(
        id: SecureRandom.uuid, workflow: workflow,
        # Re-importing into the same project adds elements rather than overwriting them.
        client_key: existing_keys.include?(spec[:client_key]) ? "node-#{SecureRandom.uuid}" : spec[:client_key],
        node_type: type, title: spec[:title].presence,
        position_x: parse_decimal(spec[:position_x], label, :x_position) || 0,
        position_y: parse_decimal(spec[:position_y], label, :y_position) || 0,
        width: parse_decimal(spec[:width], label, :width), height: parse_decimal(spec[:height], label, :height),
        estimated_quantity: parse_decimal(spec[:estimated_quantity], label, :estimated_quantity),
        estimated_quantity_unit: spec[:estimated_quantity_unit].presence,
        planned_start_on: parse_date(spec[:planned_start_on], label, :planned_start),
        planned_end_on: parse_date(spec[:planned_end_on], label, :planned_end)
      )
      node.uniqueness_checked = true # keys are unique within the file and renamed past existing ones
      type.is_quanta? ? (node.standard_rate = standard_rates[type]) : NodePricing.apply_for_type(node, type)
      apply_custom_rate(node, type, spec[:custom_rate]&.to_h, label)
      node.store_estimate # the bulk insert skips callbacks
      next if @errors.size > reported # unreadable values are already reported; skip follow-on validation noise

      @labels[node] = label
      if node.valid?
        built[spec[:client_key]] = node
        @materials[node] = build_materials(node, workflow, Array(spec[:materials]), label)
      else
        @errors << I18n.t("import.problem", label: label, problem: node.errors.full_messages.to_sentence)
      end
    end
    built
  end

  def build_materials(node, workflow, materials, label)
    materials.each_with_index.filter_map do |spec, i|
      spec = spec.to_h
      material_label = spec[:title].present? ? I18n.t("import.material_label_with_title", element: label, index: i + 1, title: spec[:title]) : I18n.t("import.material_label", element: label, index: i + 1)
      reported = @errors.size
      # Built beside the element, not through it, so saving the element never saves them too.
      material = WorkflowNodeMaterial.new(
        id: SecureRandom.uuid, workflow_node: node,
        title: spec[:title].to_s.strip, description: spec[:description].presence, position: i,
        unit_cost: parse_decimal(spec[:unit_cost], material_label, :unit_cost),
        quantity: parse_decimal(spec[:quantity], material_label, :quantity) || 1,
        currency: (spec[:currency].presence || workflow.currency).to_s.upcase
      )
      next if @errors.size > reported

      @labels[material] = material_label
      next material if material.valid?

      @errors << I18n.t("import.problem", label: material_label, problem: material.errors.full_messages.to_sentence)
      nil
    end
  end

  def apply_custom_rate(node, type, rate, label)
    return if rate.blank?
    return @errors << I18n.t("import.standard_cost_only", label: label, type: type.localized_label) unless type.allows_custom_rate? && !type.is_quanta?

    node.custom_rate_amount = parse_decimal(rate[:amount], label, :cost_amount)
    node.custom_rate_unit = rate[:unit].to_s.downcase.presence
    node.custom_rate_currency = rate[:currency].to_s.upcase.presence
  end

  def build_connections(workflow, built)
    successors = workflow.persisted? ? WorkflowConnection.finish_before_successors(workflow) : Hash.new { |hash, key| hash[key] = [] }
    known_keys = @nodes.map { |node| node[:client_key] }.to_set
    pairs = Set.new
    @connections.each_with_index.filter_map do |spec, i|
      label = I18n.t("import.connection_label", index: i + 1, from: spec[:from], to: spec[:to])
      from = built[spec[:from]]; to = built[spec[:to]]
      unless from && to
        missing = [spec[:from], spec[:to]].reject { |key| built.key?(key) }
        # Elements that failed to import are already reported; only flag ids that don't exist at all.
        unknown = missing.reject { |key| known_keys.include?(key) }
        @errors << I18n.t("import.no_element_with_id", label: label, ids: unknown.map { |key| "“#{key}”" }.join(I18n.t("import.id_separator"))) if unknown.any?
        next
      end
      connection = WorkflowConnection.new(id: SecureRandom.uuid, workflow: workflow, from_node: from, to_node: to,
        connection_type: spec[:type].presence || "data_flow", dependency: spec[:dependency].to_s.downcase.presence || "concurrent")
      @labels[connection] = label
      connection.finish_before_successors = successors
      connection.uniqueness_checked = true # repeated pairs are caught here, in the file
      connection.errors.add(:to_node_id, :already_connected_from_node) unless pairs.add?([from.id, to.id])
      if connection.errors.empty? && connection.valid?
        connection.store_conflict # the bulk insert skips callbacks
        successors[from.id] << to.id if connection.finish_to_start?
        connection
      else
        @errors << I18n.t("import.problem", label: label, problem: connection.errors.full_messages.to_sentence)
        nil
      end
    end
  end

  # One INSERT per table. Returns false (with nothing written) if the database refuses any row.
  def bulk_insert(nodes, materials, connections)
    ActiveRecord::Base.transaction(requires_new: true) do
      [[WorkflowNode, nodes], [WorkflowNodeMaterial, materials], [WorkflowConnection, connections]].each do |model, records|
        next if records.empty?

        # One microsecond apart, so elements and connections keep the file's order: they are
        # listed by (created_at, id), and the ids are random.
        now = Time.current
        model.insert_all!(records.each_with_index.map { |record, i| stamp = now + Rational(i, 1_000_000); record.attributes.merge("created_at" => stamp, "updated_at" => stamp) })
      end
    end
    true
  rescue ActiveRecord::StatementInvalid
    false
  end

  # The slow path, only after the database refused the bulk insert: each record is saved in its
  # own savepoint so every rejected one is reported, not just the first.
  def save_row_by_row(nodes, materials, connections)
    (nodes + materials + connections).each do |record|
      # A record whose element was refused is not tried: that problem is already reported.
      next if record.is_a?(WorkflowNodeMaterial) && !record.workflow_node.persisted?
      next if record.is_a?(WorkflowConnection) && !(record.from_node.persisted? && record.to_node.persisted?)

      @errors << I18n.t("import.problem", label: @labels[record], problem: record.errors.full_messages.to_sentence) unless safely_save(record)
    end
  end

  # Each save gets a savepoint: a database error would otherwise abort the whole transaction
  # and hide every problem after it. Model validations mirror the checks; this is a backstop.
  def safely_save(record)
    ActiveRecord::Base.transaction(requires_new: true) do
      record.save || raise(ActiveRecord::Rollback)
    end
    record.persisted?
  rescue ActiveRecord::StatementInvalid => e
    record.errors.add(:base, I18n.t("import.database_rejected", reason: e.cause&.message&.lines&.first&.sub(/\APG::\w+: ERROR:\s*/, "")&.strip))
    false
  end

  def node_label(spec, index)
    return I18n.t("import.element_label", index: index + 1) if spec[:client_key].blank?

    I18n.t("import.element_label_with_id", index: index + 1, id: spec[:client_key])
  end

  def parse_date(value, label, field)
    return nil if value.blank?

    Date.iso8601(value.to_s)
  rescue Date::Error
    @errors << I18n.t("import.not_a_date", label: label, field: I18n.t("import.fields.#{field}"), value: value)
    nil
  end

  def parse_decimal(value, label, field)
    return nil if value.blank?

    number = BigDecimal(value.to_s)
    return number if number.finite?

    @errors << I18n.t("import.not_finite", label: label, field: I18n.t("import.fields.#{field}"), value: value)
    nil
  rescue ArgumentError
    @errors << I18n.t("import.not_a_number", label: label, field: I18n.t("import.fields.#{field}"), value: value)
    nil
  end
end
