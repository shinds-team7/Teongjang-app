package com.flexable.api.budget;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.flexable.api.auth.CurrentUser;
import com.flexable.api.budget.BudgetDtos.DayWeightsRequest;
import com.flexable.api.budget.BudgetDtos.DayWeightsResponse;
import com.flexable.api.budget.BudgetDtos.SeedBaseRequest;
import com.flexable.api.budget.BudgetDtos.SeedTotalRequest;
import com.flexable.api.budget.BudgetDtos.SeedMoneyRequest;
import com.flexable.api.budget.BudgetDtos.SeedMoneyResponse;
import com.flexable.api.budget.BudgetDtos.SeedTransferRequest;
import com.flexable.api.budget.BudgetDtos.SettingsRequest;
import com.flexable.api.budget.BudgetDtos.SettingsResponse;
import com.flexable.api.budget.BudgetDtos.TodayResponse;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/v1/budget")
public class BudgetController {

	private final BudgetService service;
	private final SeedMoneyService seedMoney;
	private final IncomeService income;

	public BudgetController(BudgetService service, SeedMoneyService seedMoney, IncomeService income) {
		this.service = service;
		this.seedMoney = seedMoney;
		this.income = income;
	}

	@GetMapping("/income")
	BudgetDtos.IncomeResponse income(@AuthenticationPrincipal Jwt jwt) {
		return income.get(CurrentUser.id(jwt));
	}

	@PostMapping("/income")
	BudgetDtos.IncomeResponse answerIncome(@AuthenticationPrincipal Jwt jwt,
			@Valid @RequestBody BudgetDtos.IncomeAnswerRequest req) {
		return income.answer(CurrentUser.id(jwt), req);
	}

	@GetMapping("/settings")
	SettingsResponse get(@AuthenticationPrincipal Jwt jwt) {
		return service.get(CurrentUser.id(jwt));
	}

	@PutMapping("/settings")
	SettingsResponse put(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SettingsRequest req) {
		return service.put(CurrentUser.id(jwt), req);
	}

    @org.springframework.web.bind.annotation.PatchMapping("/settings/income")
    SettingsResponse changeIncome(@AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody BudgetDtos.IncomeSettingsRequest req) {
        return service.changeIncome(CurrentUser.id(jwt), req);
    }

	@GetMapping("/today")
	TodayResponse today(@AuthenticationPrincipal Jwt jwt) {
		return service.today(CurrentUser.id(jwt));
	}

	@GetMapping("/day-weights")
	DayWeightsResponse dayWeights(@AuthenticationPrincipal Jwt jwt) {
		return service.dayWeights(CurrentUser.id(jwt));
	}

	@PutMapping("/day-weights")
	DayWeightsResponse putDayWeights(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody DayWeightsRequest req) {
		return service.putDayWeights(CurrentUser.id(jwt), req);
	}

	@GetMapping("/seed-money")
	SeedMoneyResponse seedMoney(@AuthenticationPrincipal Jwt jwt) {
		return seedMoney.get(CurrentUser.id(jwt));
	}

	@PostMapping("/seed-money/entries")
	@ResponseStatus(HttpStatus.CREATED)
	SeedMoneyResponse confirmSeedMoney(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SeedMoneyRequest req) {
		return seedMoney.confirm(CurrentUser.id(jwt), req);
	}

	@PostMapping("/seed-money/transfers")
	@ResponseStatus(HttpStatus.CREATED)
	SeedMoneyResponse transferSeedMoney(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SeedTransferRequest req) {
		return seedMoney.transfer(CurrentUser.id(jwt), req.amount());
	}

	@PutMapping("/seed-money/base")
	SeedMoneyResponse putSeedBase(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SeedBaseRequest req) {
		return seedMoney.setBase(CurrentUser.id(jwt), req.base());
	}

	@PutMapping("/seed-money/total")
	SeedMoneyResponse putSeedTotal(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SeedTotalRequest req) {
		return seedMoney.setTotal(CurrentUser.id(jwt), req.total());
	}
}
