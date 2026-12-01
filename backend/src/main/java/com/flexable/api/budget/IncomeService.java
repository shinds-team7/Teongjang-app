package com.flexable.api.budget;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.flexable.api.budget.BudgetDtos.IncomeAnswerRequest;
import com.flexable.api.budget.BudgetDtos.IncomePending;
import com.flexable.api.budget.BudgetDtos.IncomeResponse;
import com.flexable.api.category.Category;
import com.flexable.api.category.CategoryGuess;
import com.flexable.api.category.CategoryRepository;
import com.flexable.api.common.ApiException;
import com.flexable.api.common.ErrorCode;
import com.flexable.api.common.TxType;
import com.flexable.api.config.AppProperties;
import com.flexable.api.transaction.Transaction;
import com.flexable.api.transaction.TransactionRepository;

/**
 * 수입일 확인(policies §11). 예정 수입액은 저절로 기록하지 않는다. 이번 수입일이 되면 앱이 "들어왔나요?"를 묻고,
 * 사용자가 [기록]을 고를 때만 그 수입일 날짜의 수입 거래로 저장한다. 수입일마다 한 번만 묻는다.
 */
@Service
public class IncomeService {

	static final String TITLE = "월 수입";
	static final String MEMO = "수입일 확인 기록";
	private static final String SALARY = "급여";

	private final SettingsRepository settings;
	private final TransactionRepository transactions;
	private final CategoryRepository categories;
	private final Clock clock;
	private final ZoneId zone;

	public IncomeService(SettingsRepository settings, TransactionRepository transactions,
			CategoryRepository categories, Clock clock, AppProperties props) {
		this.settings = settings;
		this.transactions = transactions;
		this.categories = categories;
		this.clock = clock;
		this.zone = props.zoneId();
	}

	@Transactional(readOnly = true)
	public IncomeResponse get(long userId) {
		BudgetSettings s = settings.findById(userId).orElseThrow(() -> new ApiException(ErrorCode.BUDGET_NOT_SET));
		return new IncomeResponse(pending(s, today()));
	}

	@Transactional
	public IncomeResponse answer(long userId, IncomeAnswerRequest req) {
		// 같은 수입일을 동시에 두 번 기록하지 않도록 설정 행을 잠근 뒤 확인한다.
		BudgetSettings s = settings.findForUpdate(userId).orElseThrow(() -> new ApiException(ErrorCode.BUDGET_NOT_SET));
		LocalDate today = today();
		IncomePending p = pending(s, today);
		if (p == null || !p.payday().equals(req.payday())) {
			throw new ApiException(ErrorCode.INCOME_NOT_PENDING);
		}
		if (req.record()) {
			long amount = req.amount() == null ? p.amount() : req.amount();
			// 수입일 0시로 둔다. 잔액 기준 시각은 수입일 전날 이전이라 추정 잔액에 들어간다.
			transactions.save(new Transaction(userId, category(userId), TxType.INCOME, amount, TITLE, MEMO,
					p.payday().atStartOfDay(zone).toInstant(), null, clock.instant()));
		}
		s.answerIncome(p.payday());
		return new IncomeResponse(null);
	}

	/**
	 * 확인할 수입일. 예정 수입액이 있고, 이번 정산 주기 시작 수입일이 잔액 기준 날짜보다 뒤이며(그 전 잔액이라 이번 수입이 안 들어 있음),
	 * 그 수입일에 아직 답하지 않았을 때만 있다. 다음 수입일이 오면 지난 수입일은 묻지 않는다.
	 */
	static IncomePending pending(BudgetSettings s, LocalDate today, ZoneId zone) {
		if (s.getIncomeAmount() <= 0) {
			return null;
		}
		LocalDate payday = BudgetCalculator.previousPayday(today, s.getPayday());
		LocalDate balanceDay = s.getBalanceAt().atZone(zone).toLocalDate();
		if (!payday.isAfter(balanceDay)) {
			return null;
		}
		LocalDate answered = s.getIncomeAnsweredOn();
		if (answered != null && !answered.isBefore(payday)) {
			return null;
		}
		return new IncomePending(payday, s.getIncomeAmount());
	}

	private IncomePending pending(BudgetSettings s, LocalDate today) {
		return pending(s, today, zone);
	}

	private LocalDate today() {
		return LocalDate.now(clock.withZone(zone));
	}

	/** 기본 "급여", 없으면 첫 수입 카테고리, 수입 카테고리가 없으면 "기타 수입"을 만든다. */
	private Long category(long userId) {
		List<Category> income = categories.findAllOrdered(userId, TxType.INCOME);
		return income.stream()
			.filter(c -> c.getName().equals(SALARY))
			.findFirst()
			.or(() -> income.stream().findFirst())
			.map(Category::getId)
			.orElseGet(() -> categories.save(new Category(userId, CategoryGuess.INCOME_FALLBACK, TxType.INCOME,
					"#98A2B3", "add-circle", false, clock.instant())).getId());
	}
}
