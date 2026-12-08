# Chooses the response language from an Accept-Language header such as
# "es-MX,es;q=0.9,en;q=0.5": the highest-weighted supported language, else the default.
module I18nLocale
  def self.negotiate(header)
    preferences = header.to_s.split(",").each_with_index.filter_map do |part, index|
      tag, *params = part.strip.split(";")
      next if tag.blank?

      q = params.map(&:strip).find { |p| p.start_with?("q=") }
      weight = q ? q.split("=", 2).last.to_f : 1.0
      [tag.strip.downcase.split("-").first, weight, index] if weight.positive?
    end
    supported = I18n.available_locales.map(&:to_s)
    best = preferences.sort_by { |_language, weight, index| [-weight, index] }.find { |language, _weight, _index| supported.include?(language) }
    (best&.first || I18n.default_locale).to_sym
  end

  # Runs each request in its negotiated language.
  module Controller
    def self.included(base) = base.around_action(:with_request_locale)

    private

    def with_request_locale(&) = I18n.with_locale(I18nLocale.negotiate(request.headers["Accept-Language"]), &)
  end
end
