// Lists that must agree across files, e.g. the component catalog in the backend, the demo,
// and the frontend. Each "set:" extracts items from a file; each "equal:" names sets that
// must hold exactly the same items.
//   set: name | file | block regex or * | item regex [| lower]     (fields separated by " | ")
//   equal: name, name, ...
#include <set>
#include <sstream>

#include "scan.hpp"

namespace sdd {
namespace {

// Splits on a separator string; " | " for set lines, because regexes may contain a bare "|".
std::vector<std::string> fields(const std::string& line, const std::string& separator) {
    std::vector<std::string> out;
    size_t start = 0;
    while (true) {
        const auto at = line.find(separator, start);
        std::string part = line.substr(start, at == std::string::npos ? std::string::npos : at - start);
        part.erase(0, part.find_first_not_of(' '));
        part.erase(part.find_last_not_of(' ') + 1);
        out.push_back(part);
        if (at == std::string::npos) return out;
        start = at + separator.size();
    }
}

class ConsistencyCard : public Card {
public:
    std::string name() const override { return "consistency"; }
    std::string summary() const override { return "lists that must agree across files"; }

protected:
    void inspect(const Repository& repo, const Fact& fact, CardResult& result) const override {
        std::map<std::string, std::set<std::string>> sets;
        std::map<std::string, std::string> origin;
        for (const auto& line : fact.all("set")) {
            const auto parts = fields(line, " | ");
            if (parts.size() < 4 || parts.size() > 5 || (parts.size() == 5 && parts[4] != "lower")) {
                throw std::runtime_error(fact.source() + ": 'set' needs 'name | file | block regex | item regex [| lower]', got: " + line);
            }
            const SourceFile* file = repo.find(parts[1]);
            origin[parts[0]] = parts[1];
            if (!file) { result.findings.push_back({parts[1], 0, "missing_file", "set '" + parts[0] + "': file not found", 1}); continue; }
            std::string text;
            for (const auto& l : file->lines) text += l + '\n';
            // "*" takes the whole file. Otherwise the block regex should match a short region:
            // std::regex recurses per matched character, so whole-file matches would overflow the stack.
            std::string region = text;
            if (parts[2] != "*") {
                std::smatch block;
                if (!std::regex_search(text, block, std::regex(parts[2]))) {
                    result.findings.push_back({parts[1], 0, "missing_block", "set '" + parts[0] + "': nothing matches " + parts[2], 1});
                    continue;
                }
                region = block.str(0);
            }
            const std::regex item(parts[3]);
            auto& items = sets[parts[0]];
            for (auto it = std::sregex_iterator(region.begin(), region.end(), item); it != std::sregex_iterator(); ++it) {
                std::string value = (*it).size() > 1 ? (*it)[1].str() : (*it)[0].str();
                if (parts.size() > 4 && parts[4] == "lower") for (auto& c : value) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
                items.insert(value);
            }
            result.metrics["items:" + parts[0]] = static_cast<double>(items.size());
            if (items.empty()) result.findings.push_back({parts[1], 0, "empty_set", "set '" + parts[0] + "' found no items", 1});
        }
        for (const auto& line : fact.all("equal")) {
            const auto names = fields(line, ",");
            const auto& reference = sets[names.front()];
            for (size_t i = 1; i < names.size(); ++i) {
                const auto& other = sets[names[i]];
                std::vector<std::string> missing, extra;
                for (const auto& v : reference) if (!other.count(v)) missing.push_back(v);
                for (const auto& v : other) if (!reference.count(v)) extra.push_back(v);
                if (missing.empty() && extra.empty()) continue;
                std::string message = names[i] + " differs from " + names.front() + ":";
                if (!missing.empty()) { message += " missing"; for (const auto& v : missing) message += " " + v; }
                if (!extra.empty()) { message += missing.empty() ? " extra" : "; extra"; for (const auto& v : extra) message += " " + v; }
                result.findings.push_back({origin[names[i]], 0, "mismatch", message, 1});
            }
        }
        result.metrics["comparisons"] = static_cast<double>(fact.all("equal").size());
        result.metrics["mismatches"] = static_cast<double>(result.findings.size());
    }
};

}  // namespace

std::unique_ptr<Card> make_consistency_card() { return std::make_unique<ConsistencyCard>(); }

}  // namespace sdd
