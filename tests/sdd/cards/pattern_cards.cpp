// Cards that look for patterns described by their fact: hardcoded text and placeholders.
#include "scan.hpp"

namespace sdd {
namespace {

// Secrets, credentials, local endpoints, machine paths, and other values that belong in
// configuration rather than in source code.
class HardcodedTextCard : public Card {
public:
    std::string name() const override { return "hardcoded_text"; }
    std::string summary() const override { return "credentials, endpoints, paths, and other values fixed in source"; }

protected:
    void inspect(const Repository& repo, const Fact& fact, CardResult& result) const override {
        scan_patterns(repo, fact, parse_patterns(fact, "pattern"), result);
    }
};

// Unfinished work left in the code: marker comments, stubs, empty steps, filler text.
// The words themselves live in placeholders.fact, so this source never matches them.
class PlaceholderCard : public Card {
public:
    std::string name() const override { return "placeholders"; }
    std::string summary() const override { return "unfinished-work markers, stubs, and filler"; }

protected:
    void inspect(const Repository& repo, const Fact& fact, CardResult& result) const override {
        scan_patterns(repo, fact, parse_patterns(fact, "pattern"), result);
    }
};

}  // namespace

std::unique_ptr<Card> make_hardcoded_text_card() { return std::make_unique<HardcodedTextCard>(); }
std::unique_ptr<Card> make_placeholder_card() { return std::make_unique<PlaceholderCard>(); }

}  // namespace sdd
