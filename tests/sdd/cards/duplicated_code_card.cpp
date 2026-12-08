// Finds blocks of N or more significant lines that appear in more than one place.
#include <functional>
#include <unordered_map>

#include "scan.hpp"

namespace sdd {
namespace {

struct Location { const SourceFile* file; size_t index; };  // index into the file's significant lines

class DuplicatedCodeCard : public Card {
public:
    std::string name() const override { return "duplicated_code"; }
    std::string summary() const override { return "blocks of code repeated in more than one place"; }

protected:
    void inspect(const Repository& repo, const Fact& fact, CardResult& result) const override {
        const size_t block = static_cast<size_t>(fact.number("min_block_lines", 6));
        std::vector<std::regex> ignored;
        for (const auto& pattern : fact.all("ignore_line")) ignored.emplace_back(pattern);

        // Significant lines: whitespace-collapsed, minus blank, comment, and ignored lines.
        struct Significant { std::vector<std::string> text; std::vector<int> line; };
        std::unordered_map<const SourceFile*, Significant> significant;
        const auto files = files_in_scope(repo, fact);
        for (const auto* file : files) {
            Significant& out = significant[file];
            for (size_t i = 0; i < file->lines.size(); ++i) {
                std::string text;
                bool space = false;
                for (const char c : file->lines[i]) {
                    if (c == ' ' || c == '\t' || c == '\r') { space = !text.empty(); continue; }
                    if (space) text += ' ';
                    text += c; space = false;
                }
                const bool skip = text.empty() || std::any_of(ignored.begin(), ignored.end(), [&](const std::regex& r) { return std::regex_match(text, r); });
                if (skip) continue;
                out.text.push_back(text);
                out.line.push_back(static_cast<int>(i + 1));
            }
        }

        // Index every window of `block` significant lines by its content.
        std::unordered_map<std::string, std::vector<Location>> windows;
        for (const auto* file : files) {
            const auto& lines = significant[file].text;
            for (size_t i = 0; i + block <= lines.size(); ++i) {
                std::string key;
                for (size_t k = 0; k < block; ++k) key += lines[i + k] + '\n';
                windows[key].push_back({file, i});
            }
        }

        // Report each repeated block once, at its later copies, skipping overlapping windows.
        std::unordered_map<const SourceFile*, size_t> reported_until;
        size_t duplicated_lines = 0;
        for (const auto* file : files) {
            const auto& lines = significant[file];
            for (size_t i = 0; i + block <= lines.text.size(); ++i) {
                if (i < reported_until[file]) continue;
                std::string key;
                for (size_t k = 0; k < block; ++k) key += lines.text[i + k] + '\n';
                const auto& places = windows[key];
                if (places.size() < 2) continue;
                const Location& first = places.front();
                if (first.file == file && first.index == i) continue;  // the original
                if (first.file == file && i < first.index + block) continue;  // overlaps itself
                // Extend the run while the next windows are duplicated too.
                size_t end = i + block;
                while (end < lines.text.size() && first.index + (end - i) < significant[first.file].text.size() &&
                       lines.text[end] == significant[first.file].text[first.index + (end - i)] && !(first.file == file && first.index + (end - i) >= i)) ++end;
                const int from = lines.line[i], to = lines.line[end - 1];
                result.findings.push_back({file->path, from, "duplicate",
                    "lines " + std::to_string(from) + "-" + std::to_string(to) + " (" + std::to_string(end - i) + " lines) repeat " +
                    first.file->path + ":" + std::to_string(significant[first.file].line[first.index]) + ": " + clip(lines.text[i], 60), 1});
                duplicated_lines += end - i;
                reported_until[file] = end;
            }
        }
        result.metrics["files_scanned"] = static_cast<double>(files.size());
        result.metrics["duplicate_blocks"] = static_cast<double>(result.findings.size());
        result.metrics["duplicated_lines"] = static_cast<double>(duplicated_lines);
    }
};

}  // namespace

std::unique_ptr<Card> make_duplicated_code_card() { return std::make_unique<DuplicatedCodeCard>(); }

}  // namespace sdd
