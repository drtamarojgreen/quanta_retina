module Mutations
  # Tags on elements. A tag belongs to the project's workspace (its team's, or its owner's own
  # projects), so the same tags are shared by all of that workspace's projects.
  module TagMutations
    extend ActiveSupport::Concern
    MAX_TAGS_PER_ELEMENT = 20

    included do
      field :set_element_tags, Types::WorkflowNodeType, null: false,
            description: "Replace an element's tags by name; names the workspace lacks become new tags" do
        argument :workflow_id, GraphQL::Types::ID, required: true
        argument :node_id, GraphQL::Types::ID, required: true
        argument :names, [String], required: true
      end

      field :update_tag, Types::TagType, null: false, description: "Rename or recolor a tag, for every project in its workspace" do
        argument :workflow_id, GraphQL::Types::ID, required: true
        argument :tag_id, GraphQL::Types::ID, required: true
        argument :name, String, required: false
        argument :color, String, required: false
      end
    end

    def set_element_tags(workflow_id:, node_id:, names:)
      node = owned_node!(workflow_id, node_id)
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.annotations_untagged"), extensions: { code: "VALIDATION_FAILED" }) if node.node_type.annotation?

      clean = names.map { |name| name.to_s.squish }.reject(&:blank?).uniq(&:downcase)
      raise GraphQL::ExecutionError.new(I18n.t("graphql.errors.too_many_tags", max: MAX_TAGS_PER_ELEMENT), extensions: { code: "VALIDATION_FAILED" }) if clean.size > MAX_TAGS_PER_ELEMENT

      WorkflowNode.transaction { node.tags = clean.map { |name| node.workflow.find_or_create_tag!(name) } }
      element_changed!(node)
      node
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end

    def update_tag(workflow_id:, tag_id:, **changes)
      workflow = owned_workflow!(workflow_id)
      tag = workflow.tags_in_workspace.find_by(id: tag_id) || raise(not_found(I18n.t("graphql.errors.tag_not_found")))
      tag.update!(changes.slice(:name, :color).compact)
      changed!(workflow, "updated", "project", workflow.id, tag.name) # every element showing the tag changes
      tag
    rescue ActiveRecord::RecordInvalid => e
      raise validation_failed(e)
    end
  end
end
