// SDD cards: C++ objects that check the repository's source code against a fact.
//
// A Fact (tests/sdd/facts/*.fact) is a plain-text statement of an empirical requirement:
// which files it covers, what to look for, the thresholds, and how much it weighs in the
// repository score. A Card reads a Fact, inspects the Repository, and returns its findings
// with a 0-100 score.
#pragma once

#include <map>
#include <memory>
#include <regex>
#include <string>
#include <vector>

namespace sdd {

// A parsed .fact file: "key: value" lines; keys may repeat (include, pattern, ...).
class Fact {
public:
    static Fact parse(const std::string& text, const std::string& source = "<text>");
    static Fact load(const std::string& path);

    const std::string& source() const { return source_; }
    std::string get(const std::string& key, const std::string& fallback = "") const;
    std::string require(const std::string& key) const;
    double number(const std::string& key, double fallback) const;
    std::vector<std::string> all(const std::string& key) const;
    std::string requirement() const;  // the joined "requirement:" lines

private:
    std::string source_;
    std::multimap<std::string, std::string> values_;
};

struct SourceFile {
    std::string path;                 // repository-relative, forward slashes
    std::vector<std::string> lines;
};

// The repository's text files (tracked and untracked-but-not-ignored).
class Repository {
public:
    static Repository load(const std::string& root);
    static Repository from_files(std::vector<SourceFile> files);  // for self-tests

    const std::string& root() const { return root_; }
    const std::vector<SourceFile>& files() const { return files_; }
    const SourceFile* find(const std::string& path) const;
    // Excluded from every card (from repository.fact), e.g. vendored or generated code.
    void exclude_everywhere(std::vector<std::string> globs) { global_excludes_ = std::move(globs); }
    // Files matching any include glob and no exclude glob.
    std::vector<const SourceFile*> select(const std::vector<std::string>& includes, const std::vector<std::string>& excludes) const;

private:
    std::string root_;
    std::vector<SourceFile> files_;
    std::vector<std::string> global_excludes_;
};

bool glob_match(const std::string& glob, const std::string& path);

// "label | weight | flags | regex" pattern lines used by several cards.
struct Pattern {
    std::string label;
    double weight = 1;
    std::regex regex;
    std::string source;
};
std::vector<Pattern> parse_patterns(const Fact& fact, const std::string& key);

struct Finding {
    std::string file;
    int line = 0;
    std::string label;
    std::string message;
    double weight = 1;
};

struct CardResult {
    std::string card;
    std::string fact;
    std::string requirement;
    double weight = 0;        // share of the repository score
    double score = 100;       // 0-100
    double pass_score = 0;
    std::vector<Finding> findings;
    std::map<std::string, double> metrics;  // numeric evidence
    bool passed() const { return score >= pass_score; }
};

class Card {
public:
    virtual ~Card() = default;
    virtual std::string name() const = 0;
    virtual std::string summary() const = 0;
    CardResult run(const Repository& repo, const Fact& fact) const;

protected:
    // Fills findings and metrics; scoring and bookkeeping are shared.
    virtual void inspect(const Repository& repo, const Fact& fact, CardResult& result) const = 0;
    virtual double score(const Fact& fact, const CardResult& result) const;
};

// Penalty scoring: 100 minus `penalty` per unit of finding weight beyond `allowed`.
double penalty_score(const Fact& fact, const CardResult& result);

std::unique_ptr<Card> make_card(const std::string& name);
std::vector<std::string> card_names();

}  // namespace sdd
