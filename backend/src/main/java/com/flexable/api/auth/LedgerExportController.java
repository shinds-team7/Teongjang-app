package com.flexable.api.auth;

import java.time.*;
import java.util.*;
import com.flexable.api.budget.*;
import com.flexable.api.budget.BudgetDtos.*;
import com.flexable.api.category.CategoryService;
import com.flexable.api.category.CategoryDtos.*;
import com.flexable.api.coin.*;
import com.flexable.api.coin.CoinDtos.*;
import com.flexable.api.common.TxType;
import com.flexable.api.config.AppProperties;
import com.flexable.api.outfit.OutfitService;
import com.flexable.api.outfit.OutfitDtos.*;
import com.flexable.api.scheduled.ScheduledExpenseController.Item;
import com.flexable.api.scheduled.ScheduledExpenseRepository;
import com.flexable.api.transaction.TransactionDtos.TransactionResponse;
import com.flexable.api.transaction.TransactionRepository;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;

@RestController
public class LedgerExportController {
    private final BudgetService budgets;
    private final SettingsRepository settings;
    private final SeedMoneyService savings;
    private final DailyBudgetRepository days;
    private final FixedExpensePostingRepository postings;
    private final CategoryService categories;
    private final TransactionRepository transactions;
    private final ScheduledExpenseRepository plans;
    private final CoinService coins;
    private final CoinLedgerRepository ledger;
    private final OutfitService outfits;
    private final Clock clock;
    private final AppProperties props;

    public LedgerExportController(BudgetService budgets,
            SettingsRepository settings,
            SeedMoneyService savings,
            DailyBudgetRepository days,
            FixedExpensePostingRepository postings,
            CategoryService categories,
            TransactionRepository transactions,
            ScheduledExpenseRepository plans,
            CoinService coins,
            CoinLedgerRepository ledger,
            OutfitService outfits,
            Clock clock,
            AppProperties props) {
        this.budgets = budgets;
        this.settings = settings;
        this.savings = savings;
        this.days = days;
        this.postings = postings;
        this.categories = categories;
        this.transactions = transactions;
        this.plans = plans;
        this.coins = coins;
        this.ledger = ledger;
        this.outfits = outfits;
        this.clock = clock;
        this.props = props;
    }

    record Posting(String postingKey, Long transactionId, OffsetDateTime createdAt) {}
    record Day(LocalDate date, long dailyBudget) {}
    record Totals(int transactionCount, long income, long expense, int planCount, int savingsCount,
                  long savingsTotal, int rewardCount, long ownedOutfitCount) {}
    record Snapshot(int version, UUID snapshotId, OffsetDateTime asOf, SettingsResponse settings,
                    DayWeightsResponse dayWeights, OffsetDateTime fixedPostingSince, LocalDate incomePostedOn,
                    List<Posting> postings, List<Day> dailyBudgets, List<CategoryResponse> categories,
                    List<TransactionResponse> transactions, List<Item> plans, List<SeedMoneyEntryItem> savings,
                    Wallet wallet, OutfitList outfits, List<LedgerEntry> rewards, Totals totals) {}

    @PostMapping("/api/v1/me/ledger-export")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public ResponseEntity<Snapshot> export(@AuthenticationPrincipal Jwt jwt) {
        long id = CurrentUser.id(jwt);
        ZoneId zone = props.zoneId();
        var asOf = clock.instant().atZone(zone).toOffsetDateTime();
        var config = budgets.get(id);
        var state = settings.findById(id).orElseThrow();
        var since = state.getFixedPostingSince();
        var groups = categories.list(id, null);
        Map<Long, CategoryRef> refs = new HashMap<>();
        for (var c : groups) refs.put(c.id(), new CategoryRef(c.id(), c.name(), c.color(), c.icon()));

        // Avoid the ordinary transaction list path which can post due expenses.
        var records = transactions.findByUserIdOrderByIdAsc(id).stream()
                .map(t -> TransactionResponse.of(t, refs.get(t.getCategoryId()), zone)).toList();
        var upcoming = plans.findByUserIdOrderByIdAsc(id).stream()
                .map(p -> new Item(p.getId(), p.getAmount(), p.getCategoryId(), refs.get(p.getCategoryId()),
                        p.getTitle(), p.getDate(), p.getCreatedAt().atZone(zone).toOffsetDateTime(),
                        p.getUpdatedAt().atZone(zone).toOffsetDateTime())).toList();
        var history = savings.exportHistory(id);
        var rewards = ledger.findByUserIdOrderByIdAsc(id).stream().map(coins::toEntry).toList();
        var wardrobe = outfits.list(id);
        var totals = new Totals(records.size(), sum(records, TxType.INCOME), sum(records, TxType.EXPENSE),
                upcoming.size(), history.size(), history.stream().mapToLong(SeedMoneyEntryItem::amount)
                .reduce(config.seedBase(), Math::addExact), rewards.size(),
                wardrobe.items().stream().filter(OutfitItem::owned).count());
        var posted = postings.findByUserIdOrderByIdAsc(id).stream().map(p -> new Posting(p.getPostingKey(),
                p.getTransactionId(), p.getCreatedAt().atZone(zone).toOffsetDateTime())).toList();
        var daily = days.findByUserIdOrderByIdAsc(id).stream()
                .map(d -> new Day(d.getDate(), d.getDailyBudget())).toList();
        var snapshot = new Snapshot(1, UUID.randomUUID(), asOf, config, budgets.dayWeights(id),
                since == null ? null : since.atZone(zone).toOffsetDateTime(), state.getIncomePostedOn(),
                posted, daily, groups, records, upcoming, history, coins.wallet(id), wardrobe, rewards, totals);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(snapshot);
    }

    private static long sum(List<TransactionResponse> rows, TxType type) {
        return rows.stream().filter(t -> t.type() == type).mapToLong(TransactionResponse::amount)
                .reduce(0L, Math::addExact);
    }
}
