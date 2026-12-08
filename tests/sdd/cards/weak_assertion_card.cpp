// Counts assertions in test code and flags the weak ones: checks that pass for almost any
// value (truthiness, "exists", "at least one"), or that vanish in release builds.
#include "scan.hpp"

namespace sdd {
namespace {

class WeakAssertionCard : public Card {
public:
    std::string name() const override { return "weak_assertions"; }
    std::string summary() const override { return "test assertions that can hardly fail"; }

protected:
    void inspect(const Repository& repo, const Fact& fact, CardResult& result) const override {
        const auto assertions = parse_patterns(fact, "assertion");
        const auto weak = parse_patterns(fact, "weak");
        double total = 0;
        const auto files = files_in_scope(repo, fact);
        result.metrics["files_scanned"] = static_cast<double>(files.size());
        for (const auto* file : files) {
            for (size_t i = 0; i < file->lines.size(); ++i) {
                const std::string& line = file->lines[i];
                for (const auto& a : assertions) {
                    for (auto it = std::sregex_iterator(line.begin(), line.end(), a.regex); it != std::sregex_iterator(); ++it) total += 1;
                }
                for (const auto& w : weak) {
                    if (!std::regex_search(line, w.regex) || allowed_by(fact, file->path, w.label)) continue;
                    result.findings.push_back({file->path, static_cast<int>(i + 1), w.label, clip(line), w.weight});
                    result.metrics[w.label] += 1;
                    break;
                }
            }
        }
        result.metrics["assertions"] = total;
        result.metrics["weak_assertions"] = static_cast<double>(result.findings.size());
    }

    // The share of assertions that are strong, as a percentage; weak ones count by weight.
    double score(const Fact&, const CardResult& result) const override {
        const double total = result.metrics.at("assertions");
        if (total <= 0) return result.findings.empty() ? 100 : 0;
        double weak = 0;
        for (const auto& finding : result.findings) weak += finding.weight;
        return 100.0 * (1.0 - std::min(1.0, weak / total));
    }
};

}  // namespace

std::unique_ptr<Card> make_weak_assertion_card() { return std::make_unique<WeakAssertionCard>(); }

}  // namespace sdd
