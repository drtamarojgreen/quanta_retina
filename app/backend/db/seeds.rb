QUANTA_TYPES = %w[
  quanta_porto quanta_synapse quanta_glia quanta_tissu quanta_alarma quanta_cerebra
  quanta_cogno quanta_dorsa quanta_ethos quanta_lista quanta_memora quanta_occipita
  quanta_pulsa quanta_quilida quanta_retina quanta_sensa quanta_serene
].freeze

OTHER_TYPES = %w[
  reactome_layer rdf_knowledge_graph sparql_engine ml_pipeline tf_analytics
  blender_pipeline pathway_viewer custom_3d_engine brain_connectome sorrel_ring
  text_box logo background
].freeze

(QUANTA_TYPES + OTHER_TYPES).each do |key|
  NodeType.find_or_create_by!(key: key) do |type|
    type.label = key.split("_").map(&:capitalize).join(" ")
    type.is_quanta = key.start_with?("quanta_")
    type.allows_custom_rate = !type.is_quanta
  end
end

if ENV["ADMIN_EMAIL"].present? && ENV["ADMIN_PASSWORD"].present?
  User.find_or_create_by!(email: ENV["ADMIN_EMAIL"].downcase) do |admin|
    admin.password = ENV.fetch("ADMIN_PASSWORD")
    admin.role = "admin"
  end
end
