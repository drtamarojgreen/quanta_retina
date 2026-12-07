class PublishStandardRate
  def self.call!(actor:, node_type_key:, amount:, unit:, currency:, effective_at:, change_note: nil)
    raise SecurityError, "administrator access required" unless actor&.admin?
    NodeType.transaction do
      type = NodeType.lock.find_by!(key: node_type_key, is_quanta: true)
      latest_effective_at = type.standard_rates.maximum(:effective_at)
      if latest_effective_at && effective_at <= latest_effective_at
        raise ArgumentError, "effective_at must be later than the latest published version"
      end
      version = type.standard_rates.maximum(:version).to_i + 1
      type.standard_rates.create!(version: version, amount: amount, unit: unit,
                                  currency: currency, effective_at: effective_at,
                                  published_by: actor, change_note: change_note)
    end
  end
end
