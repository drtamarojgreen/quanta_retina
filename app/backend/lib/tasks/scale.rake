# Measures how the backend copes as projects grow. Runs against the test database inside a
# transaction that is rolled back, so it leaves nothing behind.
#
#   RAILS_ENV=test bin/rails scale:benchmark                 # sizes 50, 250, 1000
#   RAILS_ENV=test SIZES=100,2000 bin/rails scale:benchmark
#
# Writes tmp/scale_benchmark.json as well as printing a table.
namespace :scale do
  desc "Benchmark import, project queries, totals refresh, and edits for growing projects"
  task benchmark: :environment do
    require "benchmark"
    sizes = ENV.fetch("SIZES", "50,250,1000").split(",").map(&:to_i)
    types = %w[researcher software_developer customer_service_agent llm_agent ml_pipeline vision_model quanta_porto]
    # The designer's own queries (app/frontend/src/models/queries.js): opening a project, the
    # totals after an edit on the graph, and the cost schedule when the timeline is open.
    project_query = <<~GQL
      query($id: ID!) { workflow(id: $id) { id name currency lockVersion
        estimate { currency pricedNodeCount unpricedNodeCount totals { currency amount } materialTotals { currency amount }
          convertedTotal { currency amount } convertedMaterialTotal { currency amount } missingExchangeRates }
        exchangeRates { currency rate } resourceUsageTotals { currency amount }
        nodeTypes { key label resourceKind isQuanta allowsCustomRate defaultRateUnit }
        nodes { id clientKey title positionX positionY width height estimatedQuantity estimatedQuantityUnit plannedStartOn plannedEndOn typeKey
          rate { amount unit currency source version } estimate { quantity quantityUnit cost currency status }
          materials { id title description unitCost currency quantity cost position } }
        connections { id fromNodeId toNodeId type dependency scheduleConflict } } }
    GQL
    totals_query = <<~GQL
      query($id: ID!) { workflow(id: $id) { scheduleConflicts { connectionId message }
        estimate { currency totals { currency amount } convertedTotal { currency amount } missingExchangeRates } exchangeRates { currency rate } } }
    GQL
    schedule_query = <<~GQL
      query($id: ID!, $g: ScheduleGranularity!) { workflow(id: $id) { costSchedule(granularity: $g) {
        unscheduledTotals { currency amount } periods { startsOn endsOn totals { currency amount } categoryTotals { category currency amount } convertedCategoryTotals { category currency amount } } } } }
    GQL
    gzip_kb = ->(body) { (ActiveSupport::Gzip.compress(body.to_json).bytesize / 1024.0).round(1) }

    sql_count = 0
    subscriber = ActiveSupport::Notifications.subscribe("sql.active_record") { |*, payload| sql_count += 1 unless payload[:name] == "SCHEMA" }
    measure = lambda do |&block|
      sql_count = 0
      result = nil
      seconds = Benchmark.realtime { result = block.call }
      [seconds * 1000, sql_count, result]
    end

    rows = []
    # Everything, the component types included, happens inside this transaction and is rolled back.
    ActiveRecord::Base.transaction do
      types.each do |key|
        NodeType.find_or_create_by!(key: key) do |t|
          human = %w[researcher software_developer customer_service_agent].include?(key)
          t.assign_attributes(label: key.humanize, palette_group: "Bench", resource_kind: human ? "human" : "agentic",
                              is_quanta: key.start_with?("quanta_"), allows_custom_rate: !key.start_with?("quanta_"))
        end
      end
      sizes.each do |n|
        user = User.create!(email: "scale-#{n}-#{SecureRandom.hex(3)}@example.test", password: "scale-password")
        random = Random.new(n)
        nodes = Array.new(n) do |i|
          start = Date.new(2027, 1, 1) + random.rand(300)
          type = types[i % types.size]
          spec = { client_key: "n#{i}", type_key: type, title: "Element #{i}", position_x: (i % 40 * 220).to_s, position_y: (i / 40 * 140).to_s,
                   planned_start_on: start.iso8601, planned_end_on: (start + 5 + random.rand(40)).iso8601 }
          unless type.start_with?("quanta_")
            human = %w[researcher software_developer customer_service_agent].include?(type)
            # People in three currencies, so totals and the schedule also convert.
            currency = human ? %w[USD EUR JPY][i % 3] : "USD"
            amount = { "USD" => "50", "EUR" => "46", "JPY" => "7500" }.fetch(currency)
            spec[:custom_rate] = human ? { amount: amount, unit: "per_hour", currency: currency } : { amount: "0.5", unit: "per_use", currency: "USD" }
            spec[:estimated_quantity] = human ? (3600 * 40).to_s : "100"
            spec[:estimated_quantity_unit] = human ? "seconds" : "uses"
          end
          spec[:materials] = [{ title: "Item #{i}", unit_cost: "120", quantity: "3" }] if (i % 3).zero?
          spec
        end
        # A layered DAG: each element links to one or two later ones; a quarter are finish-before.
        connections = (1...n).flat_map do |i|
          targets = [random.rand(i)]
          targets << random.rand(i) if random.rand < 0.5
          targets.uniq.map { |source| { from: "n#{source}", to: "n#{i}", type: "data_flow", dependency: random.rand < 0.25 ? "finish_to_start" : "concurrent" } }
        end

        import_ms, import_sql, workflow = measure.call do
          WorkflowImport.call!(user: user, nodes: nodes, connections: connections,
                               project: { name: "Scale #{n}", planned_start_on: "2027-01-01", planned_end_on: "2027-12-31",
                                          exchange_rates: [{ currency: "EUR", rate: "1.08" }, { currency: "JPY", rate: "0.0067" }] })
        end
        # Everything is in one uncommitted transaction, which PostgreSQL's autovacuum never
        # analyzes: without fresh statistics each later size gets slow plans (a 5,000-element
        # import went from 4 s to 7 s after a 2,000-element one). A real database has them.
        ActiveRecord::Base.connection.execute("ANALYZE workflow_nodes, workflow_connections, workflow_node_materials")
        context = { current_user: user }
        open_ms, open_sql, open_result = measure.call { QuantaRetinaSchema.execute(project_query, variables: { "id" => workflow.id }, context: context).to_h }
        raise "project query failed: #{open_result['errors']}" if open_result["errors"]
        totals_ms, totals_sql, totals_result = measure.call { QuantaRetinaSchema.execute(totals_query, variables: { "id" => workflow.id }, context: context).to_h }
        schedule_ms, schedule_sql, = measure.call { QuantaRetinaSchema.execute(schedule_query, variables: { "id" => workflow.id, "g" => "MONTH" }, context: context).to_h }
        weekly_ms, = measure.call { QuantaRetinaSchema.execute(schedule_query, variables: { "id" => workflow.id, "g" => "WEEK" }, context: context).to_h }
        raise "converted total missing" unless totals_result.dig("data", "workflow", "estimate", "convertedTotal")
        connect_ms, connect_sql, = measure.call do
          WorkflowConnection.create!(workflow: workflow, from_node: workflow.workflow_nodes.find_by!(client_key: "n0"), to_node: workflow.workflow_nodes.find_by!(client_key: "n#{n - 1}"),
                                     connection_type: "review", dependency: "finish_to_start")
        end
        rows << { elements: n, connections: workflow.workflow_connections.count, materials: WorkflowNodeMaterial.joins(:workflow_node).where(workflow_nodes: { workflow_id: workflow.id }).count,
                  import_ms: import_ms.round, import_queries: import_sql, open_ms: open_ms.round, open_queries: open_sql,
                  payload_kb: (open_result.to_json.bytesize / 1024.0).round, payload_gzip_kb: gzip_kb.call(open_result),
                  totals_ms: totals_ms.round, totals_queries: totals_sql, totals_kb: (totals_result.to_json.bytesize / 1024.0).round(1),
                  schedule_ms: schedule_ms.round, schedule_queries: schedule_sql, weekly_schedule_ms: weekly_ms.round,
                  add_connection_ms: connect_ms.round(1), add_connection_queries: connect_sql }
      end
      raise ActiveRecord::Rollback
    end
    ActiveSupport::Notifications.unsubscribe(subscriber)

    headers = rows.first.keys
    widths = headers.map { |h| [h.to_s.size, *rows.map { |row| row[h].to_s.size }].max }
    puts headers.each_with_index.map { |h, i| h.to_s.rjust(widths[i]) }.join("  ")
    rows.each { |row| puts row.values.each_with_index.map { |v, i| v.to_s.rjust(widths[i]) }.join("  ") }
    File.write(Rails.root.join("tmp/scale_benchmark.json"), JSON.pretty_generate(rows))
  end
end
